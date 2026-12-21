import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pairedCloses} from '../src/data/premium-comparison.mjs';
test('Premium comparison uses only identical completed intervals and separate baselines',()=>{
  const bars=prices=>prices.map((price,i)=>({timestamp:120*i,ohlc:[99,price]}));
  const a={key:'a',day:'2026-12-14',frame:'2m',candles:bars([7,4,6,8,9,10]),observedThrough:600};
  const b={...a,key:'b',candles:bars([0,8,null,4,3,2])};
  b.candles[4].partial=true;
  assert.deepEqual(pairedCloses(a,b,'2m').map(p=>[p.t,...p.changes]),[[120,0,0],[360,100,-50]]);
  for(const patch of [{key:'a'},{day:'2026-12-15'},{frame:'1m'}])assert.deepEqual(pairedCloses(a,{...b,...patch},'2m'),[]);
});
