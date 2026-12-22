import {test} from 'node:test';
import assert from 'node:assert/strict';
import {anchoredVwap} from '../src/data/anchored-vwap.mjs';
const day='2026-12-14',start=Date.parse(day+'T14:30Z')/1000;
const bars=[1,2,3].map((p,i)=>({timestamp:start+300*i,date:day,ohlc:[p,p,p-1,p+1],volume:i+1}));
test('volume weighting starts at the selected bar and pauses on gaps or missing volumes',()=>{
  assert.deepEqual(anchoredVwap(bars,'5m',start+300),[null,2,13/5]);
  assert.equal(anchoredVwap(bars,'5m',start-300),null);
  assert.equal(anchoredVwap([bars[0],bars[2]],'5m',start),null);
  assert.equal(anchoredVwap([bars[0],{...bars[1],volume:null}],'5m',start),null);
  assert.equal(anchoredVwap([{...bars[0],volume:0}],'5m',start),null);
});
test('a continuous regular session can roll over a weekend',()=>{
  const friday=Date.parse('2026-12-11T20:55Z')/1000;
  assert.deepEqual(anchoredVwap([{...bars[0],date:'2026-12-11',timestamp:friday},...bars],'5m',friday),[1,1,1.5,15/7]);
});
