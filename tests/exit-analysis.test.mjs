import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exitCheckpoints} from '../src/data/exit-analysis.mjs';
const trade={exitAt:'2026-10-26T15:22:42Z',exitPrice:2};
const start=Date.parse('2026-10-26T15:23:00Z')/1000;
const bar=m=>({timestamp:start+(m-1)*60,end:start+m*60,date:'2026-10-26',ohlc:[1,3]});
test('Exit analysis uses the exact scheduled close and leaves gaps for absent or partial bars',()=>{
  const history={observedThrough:start+1800,candles:[bar(1),bar(6),{...bar(15),partial:true}]};
  const points=exitCheckpoints(trade,history);
  assert.equal(points[0].end,start+60);
  assert.equal(points[0].change,50);
  assert.equal(points[1].close,undefined);
  assert.equal(points[2].close,undefined);
  assert.equal(exitCheckpoints({...trade,exitAt:'2026-10-26T15:23:00Z'},history)[0].close,3);
});
test('Exit analysis never advances cached data or invents a result for an open trade or zero exit',()=>{
  const history={observedThrough:start+300,candles:[{...bar(1),observedThrough:start},{...bar(5),date:'2026-10-25'},bar(15)]};
  assert.ok(exitCheckpoints(trade,history).every(p=>p.close===undefined));
  assert.deepEqual(exitCheckpoints({...trade,exitPrice:0},history),[]);
  assert.deepEqual(exitCheckpoints({...trade,exitAt:null},history),[]);
});
