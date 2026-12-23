import test from 'node:test';
import assert from 'node:assert/strict';
import {parseInventory} from '../src/data/recovery-receipts.mjs';

test('an inventory cannot substitute activation receipts or carry private records',()=>{
  const report={format:'desk-inventory-v1',checkedAt:'2026-09-20T12:30:00.000Z',backups:[]};
  const entry={release:'0123456789ab',backupAt:'2026-09-20T12:00:00.000Z',activation:true,
    previousBuild:true,files:true,rehearsal:'passed'};
  const check=(...backups)=>parseInventory({...report,backups},Date.parse(report.checkedAt));
  assert.equal(check(entry).backups[0].rehearsal,'passed');
  assert.equal(check(entry,entry),null);
  assert.equal(check({...entry,activation:false}),null);
  assert.equal(check({...entry,files:false}),null);
  assert.equal(check({...entry,private:'data'}),null);
  assert.equal(check({...entry,release:'unknown'}),null);
  assert.equal(check({...entry,backupAt:'2027-12-01T00:00:00.000Z'}),null);
});
