import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupChecklist} from '../src/data/setup-checklist.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

const data=sampleChain(),leg={...data.contracts[8],volumeAt:openAt};
const setup={sessionDate:data.clock.today,levelDate:data.clock.today,fetchedAt:new Date(openAt).toISOString(),
  through:openAt/1000,stage:'indicator-conflict',breakAt:openAt/1000-120,confirmedAt:openAt/1000,
  direction:'bullish',evidence:{candleStage:'confirmed',quoteOnBreakSide:true},
  checks:[{name:'9 / 21 EMA',passed:true},{name:'Session VWAP',passed:false}]};
test('Checklist separates pattern evidence, indicators and selected option liquidity',()=>{
  const tones=(s,c=leg,t=openAt)=>setupChecklist(s,c,data.clock,t).map(i=>i.tone);
  assert.deepEqual(tones(setup),['pass','pass','pass','fail','pass','pass']);
  assert.deepEqual(tones({...setup,stage:'expired'}).slice(0,4),['fail','fail','pending','pending']);
  assert.ok(tones(setup,leg,openAt+125000).every(t=>t==='pending'));
  assert.deepEqual(tones(setup,{...leg,mode:2}).slice(4),['pending','pending']);
  assert.equal(tones({...setup,levelDate:'2026-11-30'})[0],'pending');
});

import {candleClock} from '../src/data/setup-checklist.mjs';
test('Confirmation clock respects exchange opens, exact boundaries, DST and shortened final candles',()=>{
  const clock=(frame,iso)=>candleClock(frame,Date.parse(iso)).label;
  assert.equal(clock('2m','2026-12-14T14:31:59.999Z'),'00:01');
  assert.equal(clock('2m','2026-12-14T14:32Z'),'02:00');
  assert.equal(clock('2m','2026-07-01T13:30Z'),'02:00');
  assert.equal(clock('4h','2026-11-27T17:59Z'),'01:00');
  assert.equal(clock('2m','2026-11-27T18:00Z'),'Regular session closed');
  assert.equal(clock('2m','2026-12-13T16:00Z'),'Market closed');
});

import {levelDistances} from '../src/data/setup-checklist.mjs';
test('Closest active zone edges, inside and moving away use fresh same-session prints',()=>{
  const roles={instrument:{zones:[{type:'S',low:120,high:121},{type:'S',low:101,high:102},
    {type:'D',low:95,high:96},{type:'G',low:99,high:100}]},date:data.clock.today,status:'ok'};
  const tick={last:100,tradeTime:openAt,mode:1};
  const [s,d]=levelDistances(roles,tick,openAt,{price:99,at:openAt-1000}).items;
  assert.equal(s.trend,'Approaching');assert.equal(s.percent,1);
  assert.equal(d.gap,4);assert.equal(d.trend,'Moving away');
  assert.equal(levelDistances(roles,{...tick,last:101},openAt).items[0].trend,'Inside');
  assert.ok(levelDistances(roles,tick,openAt+31000).reason);
  assert.ok(levelDistances({...roles,status:'stale'},tick,openAt).reason);
});

import {pairMove} from '../src/data/setup-checklist.mjs';
test('Divergence separates opposite moves from size and refuses stale or mismatched data',()=>{
  const reading=(n,age=0)=>({status:'ok',quote:{provider:'IBKR',sessionType:'regular',sessionDate:data.clock.today,
    observedAt:new Date(openAt-age).toISOString(),changePercent:n,live:true,previousClose:100}});
  const compare=(q,s)=>pairMove({QQQ:q,SPY:s},openAt,.3);
  assert.equal(compare(reading(.1),reading(-.1)).opposite,true);
  assert.equal(compare(reading(.1),reading(-.1)).wide,false);
  assert.equal(compare(reading(-.4),reading(-.1)).leader,'SPY');
  assert.equal(compare(reading(-.4),reading(-.1)).wide,true);
  assert.ok(compare(reading(.4,11000),reading(.5)).reason);
  assert.ok(compare(reading(.4),{...reading(-.5),status:'stale'}).reason);
});
