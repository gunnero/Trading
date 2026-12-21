import test from 'node:test';
import assert from 'node:assert/strict';
import {positionSize} from '../src/data/position-size.mjs';
test('Position sizing rounds down, includes fees and rejects opposite stops',()=>{
  const p={side:'long',entry:1.23,stop:1.13,budget:30,fees:0};
  assert.equal(positionSize(p).quantity,3);
  assert.equal(positionSize({...p,fees:.01}).quantity,2);
  assert.equal(positionSize({...p,budget:9}).quantity,0);
  assert.equal(positionSize({...p,stop:''}),null);
  assert.equal(positionSize({...p,side:'short'}),null);
  assert.equal(positionSize({...p,side:'short',stop:1.33}).loss,30);
});
