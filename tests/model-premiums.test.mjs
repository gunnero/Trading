import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createOptionHistory} from '../server/option-history.mjs';
import {comparePremium,optionIdentity} from '../src/data/model-premiums.mjs';
import {testSession} from '../src/data/strategy-test.mjs';
import {defaultRules} from '../src/data/scan-rules.mjs';

const day='2026-12-10',start=Date.parse(day+'T14:30Z')/1000;
const trade={id:'saved',symbol:'SPY',expiration:day,strike:100,optionType:'PUT',multiplier:100,
  entryAt:day+'T14:35Z',exitAt:day+'T15:00Z',account:'Private',conId:'123456'};
const fill={at:start+240,exitAt:start+360};
const bar=(end,close)=>({date:day,timestamp:end-60,end,observedThrough:start+1800,partial:false,volume:100,ohlc:[1,close,1,12]});
const history={status:'archived',comparison:optionIdentity(trade),observedThrough:start+1800,
  candles:[bar(fill.at,2),bar(fill.at+60,9),bar(fill.exitAt,3.5),bar(fill.exitAt+60,12)]};
test('Premium comparison uses only bars ending precisely at modeled boundaries',()=>{
  assert.deepEqual(comparePremium(history,trade,'SPY',day,fill),{entry:2,exit:3.5,missing:0,change:1.5});
  const later={...history,candles:history.candles.slice(1)};
  assert.deepEqual(comparePremium(later,trade,'SPY',day,fill),{entry:null,exit:3.5,missing:1,change:null});
  for(const invalid of [{partial:true},{observedThrough:fill.at},{date:'2026-12-09'},{volume:0},{ohlc:[1,3,2,3]}]){
    const broken={...history,candles:history.candles.map((row,i)=>i===1?{...row,...invalid}:row)};
    assert.equal(comparePremium(broken,trade,'SPY',day,fill).change,null);
  }
  assert.equal(comparePremium({...history,observedThrough:fill.at},trade,'SPY',day,fill).exit,null);
});
test('Premium matches reject changed strikes, other symbols or days, duplicates and after-hours exits',()=>{
  assert.ok(comparePremium(history,{...trade,strike:150},'SPY',day,fill).reason);
  assert.ok(comparePremium(history,trade,'QQQ',day,fill).reason);
  assert.ok(comparePremium(history,trade,'SPY','2026-12-11',fill).reason);
  assert.ok(comparePremium(history,trade,'SPY',day,{...fill,exitAt:start+23460}).reason);
  assert.ok(comparePremium({...history,candles:[...history.candles,history.candles[0]]},trade,'SPY',day,fill).reason);
});
test('Only explicit one-minute comparisons echo identity, scoped to existing trades',async t=>{
  const db=new DatabaseSync(':memory:');
  const service=createOptionHistory({db,now:()=>Date.parse(day+'T15:15Z'),readTrades:journal=>journal==='ibkr'?[trade]:[],
    load:async()=>({status:'ok',bars:[[fill.at-60,2,2,2,2,4]]})});
  t.after(()=>{service.close();db.close();});
  async function request(query){
    let result;
    const res={setHeader(){},end(text){result=JSON.parse(text);}};
    await service.middleware({method:'GET',url:'/api/market/option-history?trade=saved&'+query},res);
    return {status:res.statusCode,result};
  }
  assert.equal((await request('journal=workspace&interval=1m&compare=1')).status,404);
  assert.equal((await request('journal=ibkr&interval=1m')).result.comparison,undefined);
  assert.equal((await request('journal=ibkr&interval=2m&compare=1')).result.comparison,undefined);
  const {status,result}=await request('journal=ibkr&interval=1m&compare=1');
  assert.equal(status,200);
  assert.equal(result.comparison,optionIdentity(trade));
  assert.equal(result.comparison.includes('Private'),false);
  assert.equal(result.comparison.includes('123456'),false);
  assert.equal(comparePremium(result,trade,'SPY',day,fill).entry,2);
});
test('Partial entry fills scale share costs, keep flat order fees, and ignore future volume',()=>{
  const candles=Array.from({length:195},(_,i)=>({start,sessionDate:day,complete:true,timestamp:start+i*120,end:start+(i+1)*120,
    volume:i===1?250:90000,ohlc:i===0?[99,101,98,102]:i===1?[101,100.5,99.5,102]:[101,103,101,104]}));
  const run=terms=>testSession({timeframe:'2m',status:'ok',observedThrough:start+23400,candles},day,
    {sourceDate:day,zones:[{type:'S',low:99,high:100}]},{...defaultRules,ema:false,vwap:false},
    {quantity:8,volumePct:1,fee:.5,slip:.1,spread:.05,maxBars:1,...terms});
  assert.equal(run({partial:false}).fills.length,0);
  const modeled=run({partial:true});
  assert.equal(modeled.filled,2);
  assert.equal(modeled.gross,4);
  assert.equal(modeled.costs,1.5);
  assert.equal(modeled.net,2.5);
  candles[1].volume=0;
  assert.equal(run({partial:true}).fills.length,0);
});
