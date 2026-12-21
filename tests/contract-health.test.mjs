import test from 'node:test';
import assert from 'node:assert/strict';
import {healthReading,healthWindow,deterioration} from '../src/data/contract-health.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';

const {stock,clock,contracts}=sampleChain();
const c=contracts[0],at=openAt+3000;
const start=healthReading(c,stock,clock,openAt);
const end=healthReading({...c,bid:c.bid-1,bidAt:at,bidSize:1,bidSizeAt:at},{...stock,last:stock.last+1,tradeTime:at},clock,at);

test('health flags wider spreads, thinner size and adverse premium divergence in both directions',()=>{
  assert.equal(deterioration([start,end]).length,3);
  assert.equal(deterioration([start,{...end,right:'P'}]).length,2);
  assert.equal(deterioration([start,{...end,right:'P',price:start.price-1}]).length,3);
  assert.equal(deterioration([start,{...end,price:null,bid:null}]).length,1);
});
test('contract health resets after gaps, backward updates, stale data and contract changes',()=>{
  assert.equal(healthWindow([start],end).length,2);
  for(const patch of [{bidAt:openAt-1},{key:'other'},{at:at+20000}])
    assert.equal(healthWindow([start],{...end,...patch}).length,1);
  assert.equal(healthReading(c,stock,clock,at+20000),null);
  assert.deepEqual(healthWindow([start],null),[]);
});
