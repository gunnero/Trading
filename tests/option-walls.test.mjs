import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import {createWallScan} from '../server/option-walls.mjs';
import {createChainFeed} from '../server/chain-feed.mjs';
import {wallExpiries,pairedInterest,freshWindow} from '../src/data/option-walls.mjs';
import {moveSession,wallContext} from '../src/data/daily-move.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

const day='2026-12-14',next='2026-12-15',weekly='2026-12-18';
const now=Date.parse(day+'T14:34:10Z'),open=Date.parse(day+'T14:30:00Z');
function fixture(symbol='SPY',expiry=day,at=now){
  const chain=sampleChain(symbol,expiry,at);
  chain.contracts[12].oi=50000;
  chain.contracts[5].oi=42000;
  return chain;
}

test('Wall expirations use only listed sessions, adjusted holiday Fridays and the options close',()=>{
  const dates=[weekly,next,day,'2026-12-24','2026-12-25','2026-12-20'];
  assert.deepEqual(wallExpiries(dates,now),{today:day,next,weekly});
  assert.deepEqual(wallExpiries(dates,Date.parse(day+'T21:15Z')),{today:null,next,weekly});
  assert.deepEqual(wallExpiries(dates,Date.parse('2026-12-19T18:00Z')),
    {today:null,next:'2026-12-24',weekly:'2026-12-24'});
  assert.deepEqual(wallExpiries([day],now),{today:day,next:null,weekly:null});
  assert.deepEqual(wallExpiries([day],Date.parse('2026-12-13T18:00Z')),{today:null,next:day,weekly:null});
});

test('Unique OI concentrations use matched strikes, independent medians, no volume or dealer inference',()=>{
  for(const symbol of ['SPY','QQQ']){
    const chain=fixture(symbol);
    chain.contracts[2].volume=8e6;
    const result=pairedInterest(chain,symbol,now);
    assert.equal(result.count,9);
    assert.deepEqual(result.walls.map(w=>[w.side,w.strike,w.oi]),
      [['call',chain.window[6],50000],['put',chain.window[2],42000]]);
    assert.equal(freshWindow(result,symbol,day,now),true);
    assert.equal(freshWindow(result,symbol,next,now),false);
    assert.equal(freshWindow(result,symbol,day,now+300001),false);
    assert.equal(freshWindow(result,symbol==='SPY'?'QQQ':'SPY',day,now),false);
    chain.contracts[0].oi=50000;
    assert.deepEqual(pairedInterest(chain,symbol,now).walls.map(w=>w.side),['put']);
    for(const c of chain.contracts)c.oi=0;
    chain.contracts[0].oi=10;
    assert.deepEqual(pairedInterest(chain,symbol,now).walls,[]);
  }
  assert.deepEqual(pairedInterest(sampleChain(), 'SPY',openAt).walls,[]);
});

test('Stale, delayed, duplicate, incomplete or cross-symbol legs cannot create walls',()=>{
  const chain=fixture();
  chain.contracts[13].issue=354;
  chain.contracts[4].symbol='QQQ';
  chain.contracts[2].mode=3;
  chain.contracts[8].oiAt-=300001;
  chain.contracts.push({...chain.contracts[0]});
  const result=pairedInterest(chain,'SPY',now);
  assert.equal(result.count,4);
  assert.deepEqual(result.walls,[]);
  const partial=fixture();
  partial.contracts.splice(8);
  assert.deepEqual(pairedInterest(partial,'SPY',now).walls,[]);
});

test('Scanner rotates both ETFs, deduplicates coincident expiries, reuses observations and drops changed walls',()=>{
  let at=now,changed=false;
  const seen=[];
  const feed={read(view,claim,background){
    assert.ok(!claim&&background);
    const packet=fixture(view.symbol,view.expiry||day,at);
    seen.push([packet.symbol,packet.expiry]);
    if(changed)packet.contracts[10].oi=80000;
    if(view.symbol==='QQQ')packet.dates=[day,weekly];
    return packet;
  }};
  const scanner=createWallScan(feed,()=>at);
  function cycle(){for(let i=0;i<5;i++)scanner.read();return scanner.read();}
  let result=cycle();
  assert.deepEqual(seen,[['SPY',day],['QQQ',day],['SPY',next],['SPY',weekly],['QQQ',weekly]]);
  assert.equal(result.status,'ready');
  assert.equal(result.cache.QQQ.windows[weekly].symbol,'QQQ');
  assert.equal(result.cache.SPY.windows[day].walls[0].since,now);
  at+=121000;
  result=cycle();
  assert.equal(result.cache.SPY.windows[day].walls[0].since,now);
  at+=121000;changed=true;
  result=cycle();
  assert.equal(result.cache.SPY.windows[day].walls[0].since,at);
  assert.equal(result.cache.SPY.windows[day].walls[1].since,now);
});

test('Manual TWS selection preempts the sampler and cannot be evicted by polling',t=>{
  const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),kill(){}});
  const feed=createChainFeed({python:'/test',port:'17496',clientId:75,now:()=>now,launch:()=>child});
  t.after(feed.close);
  const commands=[];
  child.stdin.on('data',line=>commands.push(JSON.parse(line)));
  const spy={symbol:'SPY',center:0,expiry:''},qqq={...spy,symbol:'QQQ'};
  feed.read(spy,false,true);
  feed.read(qqq,false,true);
  child.stdout.write(JSON.stringify({generation:2,expiry:'20261214',dates:['20261214'],
    window:[610],strikes:[610],contracts:[{id:9,right:'C',strike:610}],at:now})+'\n');
  const row=feed.read(qqq,false,true).contracts[0];
  assert.throws(()=>feed.resolve(row.key),{status:409});
  assert.equal(feed.read(qqq,true).status,'loading');
  assert.equal(feed.read(spy,false,true).status,'other');
  assert.equal(feed.read(qqq,false,true).status,'other');
  assert.equal(commands.length,3);
  assert.equal(feed.read(spy).status,'other');
});

test('Scanner waits briefly for missing legs, handles disconnection and never substitutes another ticker',()=>{
  let at=now,current={status:'offline'};
  const scan=createWallScan({read:()=>current},()=>at);
  assert.equal(scan.read().status,'offline');
  current=fixture();
  current.contracts.splice(8);
  assert.equal(scan.read().active.symbol,'SPY');
  at+=6001;
  assert.equal(scan.read().active.symbol,'QQQ');
  assert.deepEqual(scan.read().cache.QQQ.windows,{});
});

test('Wall checks require an observed level, a separate 2m retest, coverage, quote and alignment in either direction',()=>{
  for(const sign of [1,-1]){
    const symbol=sign===1?'SPY':'QQQ';
    const strike=sign===1?700:610;
    const wall={strike,side:sign===1?'call':'put',since:open};
    const observedAt=new Date(now).toISOString();
    const quote={providerSymbol:symbol,sessionDate:day,sessionType:'regular',price:strike+sign*.2,observedAt};
    const bars=[0,1].map(i=>({timestamp:open/1000+i*120,end:open/1000+(i+1)*120,sessionDate:day,
      open:strike,low:strike-.4,high:strike+.4,close:quote.price,closed:true,indicators:{ema9:strike,ema21:strike-sign,vwap:strike-sign}}));
    const data={status:'ok',timeframe:'2m',from:day,symbol,bars,quote,fetchedAt:observedAt,through:open/1000+240,
      coverage:{received:2,expected:2}};
    const instrument={symbol,zones:[{type:'S',low:strike-1,high:strike},{type:'G',low:strike,high:strike}]};
    const input={symbol,data,quotes:{[symbol]:{quote,status:'ok'}},instrument,levelDate:day,
      roles:{status:'ok',instrument},range:{low:strike-1,high:strike},session:moveSession(now)};
    const check=()=>wallContext(wall,input);
    assert.equal(check().entry,(sign===1?'Bullish':'Bearish')+' retest confirmed');
    assert.equal(check().matches.length,1);
    assert.equal(check().position,'Inside range');
    input.levelDate='2026-12-11';
    assert.equal(check().matches,null);
    assert.equal(check().setup.stage,'confirmed');
    wall.since=open+1000;
    assert.doesNotMatch(check().entry,/confirmed/);
    wall.since=open;
    bars[1].indicators.vwap=strike+sign;
    assert.equal(check().setup.stage,'indicator-conflict');
    data.coverage.received=1;
    assert.equal(check().entry,'Waiting for latest close');
    input.session=moveSession(open-60000);
    assert.equal(check().entry,'Awaiting open');
  }
});
