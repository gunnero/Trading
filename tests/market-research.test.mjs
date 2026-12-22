import assert from 'node:assert/strict';
import test from 'node:test';
import {calendarFile,correlation,dailyChanges,cumulativeChange,realizedVol} from '../src/data/market-research.mjs';

test('matched intervals and complete closes only',()=>{
  const make=prices=>dailyChanges(prices.map((p,i)=>({sessionDate:'2026-12-0'+(i+1),complete:i<4,ohlc:[p,p,p,p]})));
  const a=make([10,11,10,12,99]);
  assert.equal(a.size,3);
  assert.ok(Math.abs(cumulativeChange(a,3)-20)<1e-7);
  assert.equal(cumulativeChange(a,4),null);
  assert.equal(correlation(a,a,3),1);
  assert.ok(realizedVol(a,3)>0);
  assert.equal(correlation(a,make([1,1,1,1]),3),null);
  const b=make([10,12,9,13]);b.get('2026-12-04').prior='2026-12-01';
  assert.equal(correlation(a,b,3),null);
});
test('calendar exports escape multiline content and preserve all-day timing',()=>{
  const item={id:'test',day:'2026-12-23',title:'ABC\nEND:VEVENT,;é'.repeat(10),note:'Estimate'};
  const text=calendarFile([item,{...item,id:'clock',at:Date.parse(item.day+'T17:00:00Z')},{...item,cancelled:true}],0);
  assert.equal(text.match(/\r\nEND:VEVENT/g).length,2);
  assert.match(text,/DTSTART;VALUE=DATE:20261223/);
  assert.match(text,/DTSTART:20261223T170000Z/);
  assert.ok(text.split('\r\n').every(s=>Buffer.byteLength(s)<=75));
});
