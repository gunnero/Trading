import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quiet,deliveryStatus,allowedSetup,duplicate} from '../src/data/alert-delivery.mjs';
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

test('device status separates scheduled quiet hours from the temporary mute',()=>{
  const at=new Date(2026,2,6,22,30);
  const off='Quiet hours off · Temporary mute off';
  assert.equal(deliveryStatus({},at),off);
  assert.equal(deliveryStatus({start:'08:00',end:'08:00'},at),off);
  assert.match(deliveryStatus({start:'08:00'},at),/incomplete/);
  assert.match(deliveryStatus({end:'08:00'},at),/incomplete/);
  const cfg={start:'22:30',end:'07:00',muteUntil:at.getTime()+3600000};
  assert.equal(deliveryStatus(cfg,at),'Quiet hours active · Muted until 23:30');
  assert.equal(deliveryStatus(cfg,new Date(cfg.muteUntil)),'Quiet hours active · Temporary mute off');
  assert.equal(deliveryStatus(cfg,new Date(2026,2,7,7,0)),'Outside quiet hours · Temporary mute off');
});
