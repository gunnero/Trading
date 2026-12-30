import test from 'node:test';
import assert from 'node:assert/strict';
import {flowSummary,scopeNote,sampleNote} from '../src/data/flow-summary.mjs';

const frame={at:100000,volume:{calls:300,puts:100},volumePairs:[
  {C:{leg:{volumeAt:95000}},P:{leg:{volumeAt:94000}}}
]};
const delta={at:frame.at,minutes:5,move:-1.2,count:1,calls:4,puts:16,after:frame.volume};
const read=(changes={},speed)=>flowSummary(frame,{delta:{...delta,...changes},speed},5,'QQQ');

test('Falling price with call-heavy cumulative volume and put-heavy recent trades',()=>{
  const result=read({},{calls:-4,puts:20});
  assert.match(result.headline,/QQQ fell 1.20% .*Puts accounted for 80.0% of added volume/);
  assert.match(result.session,/Calls accounted for 75.0% of session volume/);
  assert.match(result.interval,/4 calls and 16 puts added across 1 matched strike.*Calls led the session.*per minute rose/);
});
test('Divergence uses the matched subset even if the displayed totals disagree',()=>{
  const result=read({after:{calls:4,puts:22}});
  assert.doesNotMatch(result.interval,/Calls led/);
  assert.match(read({calls:30}).interval,/Calls led during the decline/);
  assert.match(read({move:.001}).interval,/Puts led during the rise/);
  assert.match(read({move:.001}).headline,/rose <0.01%/);
});
test('Flat, unknown, zero and tied readings have distinct language',()=>{
  assert.match(read({move:0,calls:16}).headline,/flat.*evenly/);
  assert.match(read({move:null}).headline,/Price change unavailable/);
  assert.match(read({calls:0,puts:0}).headline,/No added volume/);
  assert.match(read({calls:0}).headline,/100%/);
  assert.match(read({calls:1,puts:50000}).headline,/over 99.9%/);
  assert.match(read({calls:50001,puts:50000}).headline,/just over 50%/);
});
test('Stale or unpaired volume suppresses the reading and stale interval changes never leak',()=>{
  assert.deepEqual(flowSummary(null,{delta},5,'QQQ'),{headline:'Flow paused. Waiting for a live chain.'});
  assert.match(flowSummary({volume:null},{delta},5,'QQQ').headline,/Waiting/);
  for(const result of [read({at:0}),read({minutes:1}),flowSummary(frame,{},5,'QQQ')]){
    assert.match(result.headline,/session volume/);
    assert.match(result.interval,/continuous 5m/);
    assert.doesNotMatch(result.headline,/fell/);
  }
});
test('Ticker contrast requires synchronized receipt times across both scopes',()=>{
  const totals={calls:10,puts:90};
  const stock={callVolumeAt:95000,putVolumeAt:97500};
  assert.match(scopeNote(frame,totals,stock),/Puts accounted for 90.0% of ticker volume across expirations/);
  assert.equal(scopeNote(frame,null,stock),null);
  assert.equal(scopeNote(frame,totals,{...stock,putVolumeAt:83000}),null);
  assert.equal(scopeNote(frame,totals,{}),null);
});
test('Classified samples keep unknowns and truncation visible',()=>{
  assert.equal(sampleNote(null),null);
  const side={ask:[12,12000],bid:[1,50],unknown:[2,60]};
  assert.match(sampleNote({count:2,C:side,P:side,clipped:true}),/24 at ask, 2 at bid, 4 unclassified.*truncated/);
});
