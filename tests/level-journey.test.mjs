import test from 'node:test';
import assert from 'node:assert/strict';
import {levelJourney} from '../src/data/level-journey.mjs';

const zone={low:5,high:7,type:'S'};
const bars=[7,8,9,9,4,4].map((close,i)=>({closed:true,close,low:4,high:9,end:i+1}));
test('Closed breaks precede separate retests and reverse closes invalidate earlier roles',()=>{
  const events=levelJourney(zone,[...bars,bars[1],{...bars[1],closed:false,end:9}].reverse());
  assert.deepEqual(events.map(event=>event.kind),['touch','break','retest','rejection','break','retest']);
  assert.equal(events[4].invalidates,2);
  assert.equal(events[2].breakAt,2);
  assert.equal(events[4].next,'S');
  assert.ok(levelJourney({...zone,type:'G'},bars).every(event=>event.kind==='touch'));
  assert.deepEqual(levelJourney(zone,bars.map(({low,high,...rest})=>rest)).map(event=>event.kind),['break','break']);
});
test('Interaction counts include overlapping break candles once, with retests included in rejections',async()=>{
  const {interactionCounts}=await import('../src/data/level-journey.mjs');
  assert.deepEqual(interactionCounts(levelJourney(zone,bars)),{touches:6,rejections:3,breaks:2,retests:2});
  assert.deepEqual(interactionCounts(levelJourney(zone,[{...bars[1],low:8}])),{touches:0,rejections:0,breaks:1,retests:0});
});
test('Historical replay excludes later candles, respects carried roles, and requires a full close for failure',async()=>{
  const {replayDay}=await import('../src/data/level-journey.mjs');
  const first='2026-11-23',second='2026-11-24';
  const item={zones:[zone],sourceDate:first};
  const series=bars.map((bar,i)=>({...bar,sessionDate:i<4?first:second}));
  assert.equal(replayDay(item,series,first)[0].failures,0);
  assert.equal(replayDay(item,series,second)[0].failures,1);
  assert.equal(replayDay({...item,sourceDate:second},series,second)[0].failures,0);
  assert.equal(replayDay(item,series,'2026-11-25'),null);
});
