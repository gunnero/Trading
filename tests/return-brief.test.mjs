import test from 'node:test';
import assert from 'node:assert/strict';
import {contractSnapshot} from '../src/data/desk-contract.mjs';
import {missedEvents,returnPremium} from '../src/data/return-brief.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';

test('return compares a fresh, newly observed midpoint only for the exact contract',()=>{
  const a=contractSnapshot(sampleChain().contracts[0],'2m',openAt);
  const at=openAt+10000,b={...a,at,askAt:at,bidAt:at,ask:a.ask+1};
  assert.match(returnPremium(a,b,at).detail,/Mid/);
  for(const diff of [{key:'another'},{bidAt:openAt},{at:at+16000},{mode:2}])
    assert.equal(returnPremium(a,{...b,...diff},at),null);
});
test('return lists recorded losses, contract hits and closed flips only inside the absence',()=>{
  const role={status:'ok',frame:'1h',instrument:{symbol:'QQQ',zones:[{lastFlip:{at:openAt/1000+2,to:'S',close:3}}]}};
  const events=missedEvents({from:openAt,to:openAt+6000,roles:[role,{...role,status:'stale'}],
    contracts:{history:[0,2500,7100].map(t=>({label:'Test',hit:{value:1,at:openAt+t}}))},
    setup:{alerts:[{symbol:'QQQ',lostAt:new Date(openAt+3000).toISOString()}]}});
  assert.deepEqual(events.map(e=>e.at-openAt),[3000,2500,2000]);
});
