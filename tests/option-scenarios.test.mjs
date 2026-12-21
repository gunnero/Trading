import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from '../src/data/option-scenarios.mjs';
const base={spot:100,strike:100,iv:20,hours:8760,entry:3,contracts:1,rate:5,yieldPct:0,fees:0,side:'long',right:'C'};
test('European reference values and dividend-adjusted put-call parity',()=>{
  assert.ok(Math.abs(scenario(base).value-10.45058)<.0001);
  assert.ok(Math.abs(scenario({...base,right:'P'}).value-5.57353)<.0001);
  const priced={...base,yieldPct:2};
  assert.ok(Math.abs(scenario(priced).value-scenario({...priced,right:'P'}).value-100*(Math.exp(-.02)-Math.exp(-.05)))<1e-8);
});
test('Expiry, short direction, multiplier, fees and missing inputs',()=>{
  const expired={...base,hours:0,spot:94,contracts:2,iv:NaN,fees:2};
  assert.equal(scenario(expired).pnl,-602);
  assert.equal(scenario({...expired,side:'short',right:'P'}).pnl,-602);
  for(const patch of [{spot:0},{iv:0},{hours:-1},{contracts:.1},{fees:-1}])assert.equal(scenario({...base,...patch}),null);
});
