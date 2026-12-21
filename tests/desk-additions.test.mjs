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
