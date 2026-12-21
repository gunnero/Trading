import test from 'node:test';
import assert from 'node:assert/strict';
import {contractSnapshot,contractDelta} from '../src/data/desk-contract.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

test('follow-ups require the same contract, session, ordered live quotes and current model',()=>{
  const c=contractSnapshot(sampleChain().contracts[0],'2m',openAt);
  assert.equal(contractDelta(c,{...c,key:'other'}),null);
  assert.equal(contractDelta(c,{...c,expiry:'2026-12-15'}),null);
  assert.ok(contractDelta(c,{...c,at:openAt+16000}).reason);
  assert.ok(contractDelta(c,{...c,mode:3}).reason);
  const fresh={...c,at:openAt+20000,bidAt:openAt+20000,askAt:openAt+20000,ask:c.ask+1};
  const rows=contractDelta(c,fresh).rows;
  assert.equal(rows.find(r=>r.label==='Delta').value,null);
  assert.equal(rows.find(r=>r.label==='Premium mid').value,(c.bid+fresh.ask)/2);
});
