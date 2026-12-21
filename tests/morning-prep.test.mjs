import {test} from 'node:test';
import assert from 'node:assert/strict';
import {morningSession,premarketChange} from '../src/data/morning-prep.mjs';
test('morning prep requires today’s premarket and the previous full session close',()=>{
  const now=Date.parse('2026-12-14T13:00:00Z'),day=morningSession(now);
  const quote={sessionDate:day.day,observedAt:now,sessionType:'pre',price:105,
    regularReference:{sessionDate:'2026-12-11',observedAt:'2026-12-11T21:00:00Z',price:100}};
  quote.observedAt=new Date(now).toISOString();
  const read=(patch={},time=now)=>premarketChange({status:'ok',quote:{...quote,...patch}},day,time);
  assert.equal(read().percent.toFixed(1),'5.0');
  assert.equal(read({},now+121000),null);
  assert.equal(read({sessionType:'regular'}),null);
  assert.equal(read({regularReference:{...quote.regularReference,sessionDate:'2026-12-10'}}),null);
  assert.equal(morningSession(Date.parse('2026-12-24T18:01Z')).day,'2026-12-28');
});
