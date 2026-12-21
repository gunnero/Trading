import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {executionReview} from '../server/execution-review.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

test('Only exact pre-fill quotes qualify, even across a bucket boundary and cache reopen',async t=>{
  const root=mkdtempSync(join(tmpdir(),'desk-quotes-'));
  let time=openAt-1000;
  const service=executionReview(root,()=>time);
  t.after(()=>{service.close();rmSync(root,{recursive:true,force:true});});
  const chain=sampleChain('SPY',undefined,time);
  const first=chain.contracts[0];
  Object.assign(first,{bid:1,ask:1.1});
  service.capture(chain,key=>({id:key===first.key?50:99}));
  const trade={id:'t',symbol:'SPY',conId:'50',expiration:first.expiry,optionType:'CALL',strike:first.strike,
    multiplier:100,quantity:2,position:'long',entryPrice:1.08,exitPrice:1.08,entryAt:new Date(openAt).toISOString(),exitAt:new Date(openAt+500).toISOString()};
  service.close();
  time=openAt+1000;
  const cache=executionReview(root,()=>time);
  t.after(()=>cache.close());
  const {spreads,truncated}=await cache.entrySpreads([trade,{...trade,conId:99},{...trade,exitAt:null}]);
  assert.equal(truncated,false);
  assert.equal(spreads.length,1);
  assert.equal(spreads[0].id,'t');
  assert.equal(spreads[0].percent.toFixed(2),'9.52');
  assert.equal(cache.review(trade).entry.cost,6);
  assert.equal(cache.review(trade).exit.cost,-6);
  assert.equal(cache.review({...trade,position:'short'}).entry.cost,-6);
  for(const override of [{strike:0},{conId:99},{optionType:'PUT'},{multiplier:10},{entryAt:new Date(openAt-1100).toISOString()}]){
    assert.equal(cache.review({...trade,...override}).entry,null);
  }
  time+=9000;
  assert.equal(cache.review({...trade,entryAt:new Date(time).toISOString()}).entry,null);
  assert.equal(cache.review({...trade,exitPrice:0}).exit,null);
  time+=8*86400000;
  assert.equal(cache.review(trade).entry,null);
});
