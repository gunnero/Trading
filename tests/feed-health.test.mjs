import {test} from 'node:test';
import assert from 'node:assert/strict';
import {feedHealth} from '../src/data/feed-health.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';

test('diagnostics measure the older side and only count recent fields on live contracts',()=>{
  const {contracts,clock}=sampleChain();
  const rows=contracts.slice(0,4);
  Object.assign(rows[0],{bidAt:openAt-12000,volume:0,volumeAt:openAt,oiAt:openAt-300001});
  rows[1].cached=true;
  rows[2].askAt=openAt-16000;
  rows[3].mode=3;
  const result=feedHealth(rows,clock,openAt);
  assert.deepEqual(result.states,[['Live',1],['Cached',1],['Stale',1],['Delayed',1]]);
  assert.equal(result.oldest,12000);
  assert.equal(result.models,1);
  assert.equal(result.volume,1);
  assert.equal(result.interest,0);
  assert.equal(feedHealth(rows,{open:false},openAt).oldest,null);
});
