import test from 'node:test';
import assert from 'node:assert/strict';
import {chartEvents,mergeMarkers} from '../src/data/chart-events.mjs';

const date='2026-12-21',at=time=>date+'T'+time+':00Z';
const rows=['14:30','14:34'].map(time=>({timestamp:Date.parse(at(time))/1000,date}));
const events={entry:{id:'NASDAQ:AAPL',symbol:'AAPL',group:'STOCKS'},briefing:{
  now:Date.parse(at('21:45')),news:{status:'stale',data:{articles:[{publishedAt:at('14:31'),title:'Story'},{publishedAt:at('14:33'),title:'Gap'}]}},
  calendar:{data:{events:[{title:'Test',date:at('14:34')},{title:'Future',date:at('23:00')},{title:'Skip',date:at('14:34'),status:'cancelled'}]}},
  earnings:{data:{events:[{symbol:'AAPL',date,window:'after'}]}}
},journal:{trades:[{symbol:'SPY',entryAt:at('14:30')},{symbol:'AAPL',entryAt:at('14:31'),exitAt:at('14:35')}]}};
test('Match exact candles and symbols, retain simultaneous markers, skip gaps and future and cancelled events',()=>{
  const found=chartEvents(rows,'2m','AAPL',events);
  assert.deepEqual(found.map(item=>item.label),['N','T','C','T']);
  assert.match(found[0].description,/Cached/);
  const merged=mergeMarkers([{index:1,label:'B',description:'Break'}],found);
  assert.equal(merged.length,2);assert.match(merged[1].description,/Break.*Test.*exit/);
});
test('Company earnings are date markers only, without intraday time guesses',()=>{
  const found=chartEvents(rows.slice(0,1),'D','AAPL',events);
  assert.deepEqual(found.map(item=>item.label),['C','N','N','E','T','T']);
  assert.ok(chartEvents(rows,'D','SPY',events).every(item=>item.label!=='E'));
});
