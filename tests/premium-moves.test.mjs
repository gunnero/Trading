import {test} from 'node:test';
import assert from 'node:assert/strict';
import {premiumMoves} from '../src/data/premium-moves.mjs';

test('premium changes use observed midpoints at the requested horizon with no substitution',()=>{
  const history=new Map();
  function observe(minutes,mid,mode=1,key='call'){
    const now=60000*minutes;
    return premiumMoves(history,[{key,bid:mid-.05,ask:mid+.05,bidAt:now,askAt:now,mode}],{open:true},now).get(key);
  }
  assert.deepEqual(observe(0,4),[null,null,null]);
  assert.deepEqual(observe(1,5),[25,null,null]);
  assert.equal(observe(2,3,2),undefined);
  assert.deepEqual(observe(5,2),[null,-50,null]);
  assert.deepEqual(observe(15,6),[null,null,50]);
  assert.deepEqual(observe(16,6,1,'put'),[null,null,null]);
  assert.deepEqual(observe(31,3),[null,null,null]);
});
