import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nearestAlert} from '../src/data/level-alerts.mjs';
const day='2026-12-14',now=Date.parse(day+'T15:00Z');
const quote={price:100,live:true,sessionType:'regular',sessionDate:day,observedAt:new Date(now).toISOString(),provider:'IBKR'};
const instrument={sourceDate:day,zones:[{type:'G',low:99,high:101},{type:'S',low:100.05,high:101}]};
test('Level proximity needs fresh matching session quotes and excludes gaps and stale sheets',()=>{
  const read=(patch={},sheet=instrument)=>nearestAlert(sheet,day,{status:'ok',quote:{...quote,...patch}},now);
  assert.equal(read().zone.type,'S');
  assert.equal(read({price:101}).distance,0);
  assert.equal(read({}, {...instrument,sourceDate:'2026-12-11'}),null);
  for(const patch of [{price:99},{live:false},{provider:'Yahoo Finance'},{sessionType:'pre'},{observedAt:new Date(now-31000).toISOString()}])assert.equal(read(patch),null);
});
