import test from 'node:test';
import assert from 'node:assert/strict';
import {liquidityGrid} from '../src/data/liquidity-map.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';
test('heatmap shades tighter spreads and higher sizes, excludes delayed and stale fields',()=>{
  const chain=sampleChain(),a={...chain.contracts[0],volumeAt:openAt};
  const b={...a,ask:a.ask+.6,bidSize:0,askSizeAt:openAt-16000,volumeAt:openAt-300001};
  const [x,y,z]=liquidityGrid([a,b,{...a,mode:3}],chain.clock,openAt);
  assert.equal(x.cells[0].strength,1);
  assert.equal(y.cells[0].caution,true);
  assert.equal(y.cells[1].value,0);
  assert.equal(y.cells[1].caution,true);
  assert.deepEqual(y.cells.slice(2),[{},{}]);
  assert.deepEqual(z.cells,[{},{},{},{}]);
});
