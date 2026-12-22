import {test} from 'node:test';
import assert from 'node:assert/strict';
import {describeConditions,sessionConditions,relativeSeries} from '../src/data/session-conditions.mjs';

const start=Date.parse('2026-12-14T14:30:00Z'),now=start+60*60000;
const chart=(symbol,delta=.05)=>({
  symbol,status:'ok',timeframe:'5m',fetchedAt:new Date(now).toISOString(),
  quote:{sessionDate:'2026-12-14',observedAt:new Date(now).toISOString()},
  candles:Array.from({length:12},(_,i)=>{
    const a=100+delta*i,b=a+delta;
    return {timestamp:start/1000+i*300,ohlc:[a,b,Math.min(a,b),Math.max(a,b)]};
  })
});
test('apply observed range, efficiency and direction to the same window',()=>{
  const a=chart('SPY');
  assert.equal(sessionConditions(a,chart('QQQ'),now).state,'Trending up');
  assert.equal(sessionConditions(a,chart('QQQ',-.05),now).state,'Mixed');
  assert.equal(describeConditions(chart('SPY',-.05).candles).state,'Trending down');
  assert.equal(describeConditions(chart('SPY',0).candles).state,'Ranging');
  assert.equal(describeConditions(chart('SPY',.1).candles).state,'Volatile');
});
test('pause stale, gapped, incomplete and wrong-symbol comparisons',()=>{
  const a=chart('SPY'),b=chart('QQQ');
  for(const bad of [{...b,status:'stale'},a,{...b,candles:b.candles.slice(1)},{...b,fetchedAt:new Date(start).toISOString()}])
    assert.equal(sessionConditions(a,bad,now),null);
  b.candles.at(-1).partial=true;
  assert.equal(sessionConditions(a,b,now),null);
  b.quote.observedAt=new Date(now-1).toISOString();
  assert.equal(sessionConditions(a,b,now).through,now-300000);
});
test('normalize each price series from its own opening print',()=>{
  const a=chart('SPY'),b=chart('QQQ',.06);
  b.candles.forEach(c=>{c.ohlc=c.ohlc.map(p=>p*2);});
  const [spy,qqq]=relativeSeries(sessionConditions(a,b,now));
  assert.equal(spy[0],0);
  assert.equal(qqq[0],0);
  assert.equal((qqq.at(-1)-spy.at(-1)).toFixed(2),'0.12');
});
