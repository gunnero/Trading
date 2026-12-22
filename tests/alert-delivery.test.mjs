import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quiet,allowedSetup,duplicate} from '../src/data/alert-delivery.mjs';
test('quiet hours cross midnight and temporary mute expires',()=>{
  const cfg={start:'22:30',end:'07:00'};
  assert.ok(quiet(cfg,new Date(2026,2,5,23,1)));
  assert.ok(quiet(cfg,new Date(2026,2,6,6,59)));
  const t=new Date(2026,2,6,7,0);
  assert.ok(!quiet(cfg,t));
  assert.ok(quiet({...cfg,muteUntil:t.getTime()+1},t));
});
test('combined alert needs a matching fresh confirmation and a healthy scan',()=>{
  const now=Date.now(),rule={listing:'QQQ',retest:'bullish',key:'sample'};
  const event={listing:'QQQ',direction:'bullish',confirmedAt:new Date(now-40000).toISOString()};
  const feed={alerts:[event],enabled:true,scanState:'ready',lastScan:new Date(now).toISOString()};
  assert.ok(allowedSetup(rule,feed,now));
  assert.ok(!allowedSetup(rule,feed,now+181000));
  assert.ok(!allowedSetup({...rule,listing:'SPY'},feed,now));
  assert.ok(!allowedSetup(rule,{...feed,lastScan:'invalid'},now));
  assert.ok(!allowedSetup(rule,{...feed,scanState:'partial'},now));
  event.lostAt=new Date(now).toISOString();
  assert.ok(!allowedSetup(rule,feed,now));
  assert.ok(duplicate([rule],rule));
  assert.ok(!duplicate([rule],{...rule,retest:''}));
});
