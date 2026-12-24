import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {createDeskAssistant} from '../server/desk-assistant.mjs';
import {createDeskContext} from '../server/desk-context.mjs';
import {dailyStudies,studyWindow} from '../server/desk-studies.mjs';
import {priorFocus,sharedHistory,contractFacts,verifyFigures,ruleCheck} from '../server/desk-reasoning.mjs';
import {defaultRules} from '../src/data/scan-rules.mjs';

const day='2026-11-27';
const now=Date.parse(day+'T15:00:00Z');
const contract={key:'qqq.fixture',symbol:'QQQ',expiry:day,strike:602,right:'C',at:now,mode:1,
  premiumFrame:'2m',bidAt:now,askAt:now,bid:1,ask:1.1,modelAt:now,delta:.4321,iv:.2,
  volume:800,volumeAt:now,oi:400,oiAt:now,underlying:602.4};
const stamp=now/1000;
const fixture={
  now:()=>now,
  workspace:()=>({levelText:'LVLS '+day+'\nQQQ|4h|S 602-601\n',watchText:'###FUND,NASDAQ:QQQ',preferences:{setupInterval:'2m'}}),
  market:{setupHistory:async(symbol,timeframe,from)=>({symbol,timeframe,from,status:'ok',through:stamp,
    quote:{sessionDate:day,price:602.4},bars:[0,1].map(index=>({
      end:stamp-120*(1-index),closed:true,sessionDate:day,open:601.8,low:601.75,high:602.7,close:602.4,
      indicators:{ema9:602,ema21:601.85,vwap:601.8},
    }))})},
};
const setupOf=data=>data.sources.find(s=>s.id==='setups')?.rows[0]?.setup;

test('a selected setup uses the current rule version, indicator switches and the active listing',async()=>{
  const opts={chartView:{key:'QQQ',frame:'4h'}};
  const context=createDeskContext({...fixture,ruleVersions:()=>[{id:3,rules:{...defaultRules,confirm:2,vwap:false}}]});
  const first=await context('Check this setup',opts);
  assert.deepEqual(first.focus.symbols,['QQQ']);
  assert.equal(setupOf(first).version,3);
  assert.equal(setupOf(first).stage,'retesting');
  assert.equal(setupOf(first).checks.length,1);
  const baseline=await createDeskContext(fixture)('Check this setup',opts);
  assert.equal(setupOf(baseline).stage,'confirmed');
  const absent=await createDeskContext({...fixture,ruleVersions:()=>{throw Error();}})('Check this setup',opts);
  assert.equal(absent.sources.find(s=>s.id==='setups').status,'unavailable');
  const report=ruleCheck({title:'Rules',rules:'Check stage = confirmed\nCheck closes >= 2\nCheck EMA = aligned\nCheck VWAP = aligned\nCheck spread <= 5%\nCheck frame = 7m\nProse'}, {...first,trackedContract:contract});
  assert.deepEqual(report.rows.map(r=>r.title.split(' · ')[0]),['Conflict','Match','Match','Unavailable','Conflict','Unrecognized']);
  assert.match(report.message,/1 other lines/);
});

test('private similar setups query matches listing, direction, frame and prior sessions without inventing returns',async()=>{
  const base={listing:'QQQ',symbol:'QQQ',direction:'bullish',frame:'2m',day:'2026-11-25',confirmedAt:stamp-172800,
    source:'Fixture',outcome:{move:.75},checks:[{name:'Session VWAP',passed:true}]};
  const rows=[base,...[{outcome:null},{listing:'OTHER:QQQ'},{direction:'bearish'},{frame:'5m'},{day}].map(x=>({...base,...x}))];
  const data=await createDeskContext({...fixture,strategy:{read:()=>({rows,truncated:true})}})('Find similar historical setups for QQQ');
  assert.equal(data.localOnly,true);
  assert.equal(data.sources.length,1);
  const source=data.sources[0];
  assert.equal(source.rows.length,2);
  assert.match(source.message,/0.750% mean directional move.*1 measured/);
  assert.match(source.rows[1].detail,/unavailable/);
});

test('prior shared context and ambiguity resolution respect private context barriers and prompt order',async()=>{
  const turns=Array.from({length:22},(_,i)=>({shared:i!==2,question:i===0?'QQQ divergence':'Other '+i,
    data:{localOnly:i===1,focus:{symbols:i===0?['QQQ']:['SPY'],topic:'chart'},answer:{text:'Fixture'}}}));
  const matched=sharedHistory(turns,'QQQ divergence?',{symbols:['QQQ'],topic:'chart'});
  assert.equal(matched.length,10);
  assert.equal(matched[0].question,'QQQ divergence');
  assert.ok(!matched.some(row=>['Other 1','Other 2'].includes(row.question)));
  assert.equal(matched.at(-1).question,'Other 21');
  const context=createDeskContext(fixture);
  const first=await context('Saved QQQ and SPY levels');
  const previous=priorFocus([{data:first}],'What about the first one?');
  assert.deepEqual(previous.symbols,['QQQ']);
  const next=await context('What about the first one?',{previous});
  assert.deepEqual(next.focus.symbols,['QQQ']);
  const ambiguous=await context('What about it?',{previous:first.focus});
  assert.equal(ambiguous.topic,'clarify');
  assert.equal(ambiguous.localOnly,true);
});

test('calculation checks use captured figures, source precision and completed candles only',()=>{
  const evidence={trackedContract:contract,chartSnapshots:[{id:'chart',candles:[
    {status:'completed',close:602.45},{status:'unconfirmed',close:602.5}]}]};
  const values=contractFacts(contract);
  assert.equal(values['volume/oi'],2);
  assert.equal(contractFacts({...contract,volumeAt:now-400000})['volume/oi'],null);
  const checks=verifyFigures('Bid = 1.00, Ask = 1.10. Spread = 9.52%. Delta = 0.4321. IV = 20%. Volume/OI = 2×. Latest completed candle close = 602.45.',evidence);
  assert.equal(checks.length,7);
  assert.ok(checks.every(c=>c.passed));
  assert.equal(verifyFigures('Delta = 0.4',{trackedContract:{...contract,modelAt:now-20000}})[0].passed,false);
  assert.equal(verifyFigures('Latest completed candle close = 602.50.',evidence)[0].passed,false);
});

test('automatic reports run once per available window, handle early closes, and exclude private records',async()=>{
  let at=now;
  let reports=[];
  const store={read:()=>reports,save:next=>reports=next};
  const studies=dailyStudies({store,now:()=>at,context:async()=>({
    day,generatedAt:new Date(at).toISOString(),session:{schedule:'Fixture'},topic:'briefing',
    sources:[{id:'quotes',status:'ok',rows:[{title:'QQQ',observation:{
      symbol:'QQQ',provider:at>=Date.parse(day+'T18:00:00Z')?'Alternate':'Fixture',price:reports.length?101:100,observedAt:new Date(at).toISOString(),
    }}]},{id:'journal',rows:[{title:'Secret'}]}],
  })});
  for(const time of ['13:05','13:06','17:01','18:04','18:06']){
    at=Date.parse(day+'T'+time+':00Z');
    await studies.tick();
  }
  assert.deepEqual(reports.map(r=>r.phase),['Morning','Midday','Closing']);
  assert.match(reports[1].changes[0],/\+1.00% since morning/);
  assert.equal(reports[2].changes.length,0);
  assert.equal(studyWindow(Date.parse('2026-11-26T17:00:00Z')),null);
  assert.equal(JSON.stringify(reports).includes('Secret'),false);
  studies.close();
});

test('dual images need separate sharing, audio requires consent, and conflicting figures are withheld',async()=>{
  const db=new DatabaseSync(':memory:');
  const inputs=[];
  let blocked=false;
  const handler=createDeskAssistant({...fixture,db,key:'fixture',videoAvailable:false,aiPolicy:{read:()=>({block:blocked})},
    fetcher:async(_url,{body})=>{
      inputs.push(body);
      if(body instanceof FormData)return Response.json({text:'Voice fixture'});
      const answer=JSON.stringify({answer:body.includes('bad delta')?'Delta = 0.9':'Fixture',sourceIds:[]});
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:answer}]}]});
    }});
  const server=createServer((req,res)=>handler(req,res,()=>res.end()));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const post=async(path,body)=>(await fetch('http://127.0.0.1:'+server.address().port+'/api/desk/'+path,
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
  try{
    const jpeg='data:image/jpeg;base64,/9j/ANk=';
    const request={chatId:null,ai:true,question:'Compare my QQQ levels',screenshot:jpeg,comparisonImage:jpeg,shareImage:true};
    assert.match((await post('ask',request)).message,/confirm sharing/);
    request.shareComparisonImage=true;
    assert.match((await post('ask',{...request,question:'My journal'})).message,/stay local/);
    const clip={samples:Buffer.alloc(3200).toString('base64')};
    assert.match((await post('voice',clip)).message,/Confirm sharing/);
    clip.share=true;
    blocked=true;
    assert.match((await post('voice',clip)).message,/blocked/);
    blocked=false;
    let disconnect;
    const response={setHeader(){},once(event,fn){assert.equal(event,'close');disconnect=fn;},end:assert.fail};
    await handler({url:'/api/desk/voice',method:'POST',headers:{'content-type':'application/json'},
      async *iterator(){yield Buffer.from(JSON.stringify(clip));disconnect();}},response,assert.fail);
    const capped=await post('library',{kind:'budget',limit:0});
    assert.equal(capped.usage.requests,0);
    assert.equal(capped.usage.estimated,0);
    assert.match((await post('voice',clip)).message,/budget/);
    assert.equal((await post('library',{kind:'budget',limit:5})).usage.requests,0);
    assert.equal(inputs.length,0);
    const result=await post('ask',request);
    assert.equal(result.chat.turns[0].data.screenshotCount,2);
    assert.equal(JSON.parse(inputs[0]).input[0].content.filter(c=>c.type==='input_image').length,2);
    assert.doesNotMatch(JSON.stringify(result),/data:image/);
    assert.equal((await post('voice',clip)).transcript,'Voice fixture');
    assert.equal(inputs.at(-1).get('file').size,3244);
    const data=await post('ask',{ai:true,contract,question:'Check the bad delta in QQQ levels'});
    assert.match(data.aiError,/withheld/);
    assert.equal(data.answer,undefined);
  }finally{
    await new Promise(resolve=>server.close(resolve));
    handler.close();
    db.close();
  }
});
