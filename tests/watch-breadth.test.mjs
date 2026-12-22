import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchBreadth} from '../src/data/watch-breadth.mjs';
test('separate stock coverage for change and each indicator, excluding stale and extended quotes',()=>{
  const now=Date.parse('2026-12-14T16:00:00Z'),sessionDate='2026-12-14';
  const list=['AA','BB','CC','DD','EE','FF'].map(symbol=>({symbol,id:'NYSE:'+symbol,group:symbol==='FF'?'FUND':'STOCKS'}));
  const quotes=Object.fromEntries(list.map((e,i)=>[e.id,{status:i===3?'stale':'ok',
    quote:{sessionDate,change:i-1,provider:'Example',observedAt:new Date(now).toISOString(),sessionType:i===4?'pre':'regular'}}]));
  const byKey={'NYSE:AA':{sessionDate,through:now/1000,lastClosedPrice:5,indicators:{vwap:4,ema9:6}}};
  const b=watchBreadth(list,quotes,{byKey},now);
  assert.deepEqual([b.up,b.down,b.flat,b.used,b.total],[1,1,1,3,5]);
  assert.deepEqual(b.indicators.map(i=>[i.above,i.count]),[[1,1],[0,1],[0,0]]);
  assert.equal(watchBreadth(list,quotes,{byKey},now+86400000).used,0);
});
