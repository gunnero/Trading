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

import {excursions} from '../src/data/exit-analysis.mjs';
test('Observed excursions include fills, omit edge candles and reverse direction for shorts',()=>{
  const leg={entryAt:'2026-10-26T15:22:12Z',exitAt:'2026-10-26T15:25:45Z',entryPrice:2,exitPrice:4,position:'long',quantity:3,multiplier:100};
  const history={observedThrough:start+300,candles:[0,1,2,3].map(i=>({...bar(i),ohlc:i===1||i===2?[2,2,1.5,3]:[2,2,.05,50]}))};
  const long=excursions(leg,history);
  assert.equal(long.minutes,2);
  assert.equal(long.best.source,'Exit');
  assert.equal(long.best.amount,600);
  assert.equal(long.worst.percent,-25);
  assert.equal(long.partial,true);
  const short=excursions({...leg,position:'short'},history);
  assert.equal(short.best.amount,150);
  assert.equal(short.worst.amount,-600);
  assert.equal(excursions(leg,{...history,observedThrough:start}),null);
  assert.equal(excursions({...leg,exitAt:null},history),null);
  assert.equal(excursions(leg,{...history,candles:history.candles.map(c=>({...c,partial:true}))}),null);
});
