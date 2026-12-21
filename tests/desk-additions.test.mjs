import test from 'node:test';
import assert from 'node:assert/strict';
import {changesSince,changesSnapshot} from '../src/data/desk-changes.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';

test('question comparisons match sessions, providers, dated zones and live pin midpoints',()=>{
  const sheet={instruments:{QQQ:{sourceDate:'2026-12-14',zones:[{low:610,high:611}]}}};
  const leg=sampleChain().contracts[0];
  const read=(price,provider='Fixture',at=openAt)=>changesSnapshot({QQQ:{status:'ok',quote:{price,observedAt:at,provider,sessionDate:'2026-12-14'}}},sheet,[leg],at);
  const before=read(609);
  assert.match(changesSince(before,read(612))[0].detail,/above/);
  assert.doesNotMatch(changesSince(before,read(612,'Other'))[0].detail,/above/);
  assert.match(changesSince(before,read(612))[2].detail,/→/);
  assert.equal(changesSince(before,read(612,'Fixture',openAt+16000))[2].price,null);
});

import {personalCoach} from '../src/data/personal-coach.mjs';
test('coach separates accounts, unknown checks and later entries',()=>{
  const row={symbol:'QQQ',firm:'IBKR',account:'private-a',review:{retest:false},entryAt:'2026-12-14T15:00:00Z',tags:['Early entry']};
  const prior={...row,entryAt:'2026-12-10T15:00:00Z'};
  const result=personalCoach([row,prior,{...row,review:{}},{...prior,account:'private-b'},{...row,entryAt:'2026-12-14T20:00:00Z'}],openAt);
  assert.equal(result.rows.length,2);
  assert.match(result.rows[0].title,/2 today vs 1 earlier/);
  assert.match(result.rows[0].detail,/Repeated today.*retest.*Early entry/);
  assert.match(result.rows[0].detail,/1\/1 missed vs 1\/1 missed/);
  assert.doesNotMatch(JSON.stringify(result),/private-/);
});

import {inboxRows} from '../src/data/desk-inbox.mjs';
test('inbox orders recorded hits and separates timed releases without marking anything read',()=>{
  const alert={confirmedAt:1000,unread:true};
  const rows=inboxRows({now:5000,setup:{alerts:[alert]},portfolio:{items:[{kind:'price',at:2000}]},
    local:[{label:'sample',hit:{at:3000,value:2}}],events:['estimated','cancelled'].map(status=>({impact:'High',date:new Date(6000).toISOString(),status}))});
  assert.deepEqual(rows.recent.map(r=>r.kind),['Contract','Price','Setup']);
  assert.equal(rows.upcoming.length,1);
  assert.equal(alert.unread,true);
});
