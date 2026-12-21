import test from 'node:test';
import assert from 'node:assert/strict';
import {filterContracts,validFilters} from '../src/data/contract-filters.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';

test('Contract filters require fresh selected measurements and accept absolute put delta',()=>{
  const {clock,contracts}=sampleChain();
  const row={...contracts[1],volumeAt:openAt,model:{at:openAt,delta:-.5}};
  const filters=validFilters({minDelta:'.5',maxDelta:'.5',minAsk:0,width:10,oi:1,volume:1});
  const inputs=[row,{...row,model:null},{...row,volumeAt:openAt-300001},{...row,cached:true},{...row,askAt:0}];
  assert.deepEqual(filterContracts(inputs,filters,clock,openAt),[row]);
  assert.equal(validFilters({minAsk:2,maxAsk:1}),null);
  assert.equal(validFilters({volume:.5}),null);
  assert.equal(validFilters({minDelta:1.1}),null);
  assert.equal(filterContracts(inputs,{},clock,openAt),inputs);
});
