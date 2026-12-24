import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyFigures} from '../server/desk-figures.mjs';
import {contractDelta,contractSource} from '../src/data/desk-contract.mjs';
import {figureCoverage} from '../src/data/desk-coverage.mjs';

const day='2026-11-27',generatedAt=day+'T15:00:00Z',at=Date.parse(generatedAt);
function snapshot(at,bid,ask,iv){
  return {key:'A',symbol:'QQQ',right:'C',strike:603,premiumFrame:'2m',expiry:day,
    bid,ask,iv,bidAt:at,askAt:at,modelAt:at,at,mode:1,volume:500,volumeAt:at,oi:250,oiAt:at};
}
const current=snapshot(at,1,1.1,.21);
const delta=contractDelta(snapshot(at-30000,.95,1.05,.19),current);
const source=contractSource(current);
source.rows.unshift({title:'Comparison since '+new Date(delta.at).toISOString()});
const evidence={day,generatedAt,sources:[source],trackedContract:current,contractDelta:delta};
function blocked(text,context=evidence){
  const checks=verifyFigures(text,context);
  assert.ok(checks.some(c=>!c.passed),text);
}

test('contract changes use both snapshots, validate units and expose the arithmetic',()=>{
  const text='QQQ midpoint change = +$0.05. IV change = +2 pp. Midpoint change = 5%. Volume/OI = 2×.';
  const checks=verifyFigures(text,evidence);
  assert.equal(checks.length,4);
  assert.ok(checks.every(c=>c.passed&&c.formula));
  assert.deepEqual(checks[0].records,[0,1]);
  assert.equal(checks[0].formula,'1.05 − 1');
  assert.equal(checks[3].formula,'500 ÷ 250');
  assert.deepEqual(figureCoverage({text,figureChecks:checks}).unverified,[]);
  for(const text of ['Midpoint change = -$0.05','Midpoint change = 5 pp','IV change = 2%',
    'IV change = $2','A midpoint = 1.05','SPY bid = 1','spy bid = 1','SPY midpoint after +10% = 1.155',
    'midpoint = 1.05 USD million','midpoint = 1.05 cents','midpoint = 1.05 EUR','volume = 500 bp',
    'volume = $500','Volume/OI = 2%','Delta = 0.4','Bid = 1.00 * 3','1.10 - 1.00 = 20'])blocked(text);
  const comparison={trackedComparison:[snapshot(at,1.05,1.15,.22),current]};
  blocked('E minus B midpoint = 1.05',comparison);
  blocked('A minus B midpoint after +10% = 1.155',comparison);
  blocked('Midpoint change = 5%',{...evidence,contractDelta:null});
  blocked('Midpoint change = 5%',{...evidence,contractDelta:{rows:[{label:'Premium mid',old:1,value:50}]}});
});

test('stale, missing and future evidence cannot validate a numeric claim',()=>{
  for(const trackedContract of [snapshot(at-16000,1,1.1,.2),snapshot(at+2000,1,1.1,.2),{...current,cached:true}]){
    blocked('Bid = $1',{...evidence,trackedContract});
  }
  blocked('Bid = 1',{...evidence,sources:[{id:'contract',status:'unavailable'}]});
  for(const claim of ['Midpoint = 1.05','Midpoint after +10% = 1.155','QQQ quote = 600','Latest completed candle close = 600'])blocked(claim,{});
});

test('daily change checks the actual session baseline before trusting reported percentages',()=>{
  const item={symbol:'QQQ',observedAt:generatedAt,price:101,previousClose:100,changePercent:1};
  const context=observation=>({day,generatedAt,sources:[{id:'quotes',rows:[{observation}]}]});
  const [check]=verifyFigures('QQQ quote change is 1%.',context(item));
  assert.ok(check.passed);
  assert.equal(check.formula,'(101 − 100) ÷ 100 × 100');
  for(const invalid of [{changePercent:2},{observedAt:null},{observedAt:'2026-11-26T14:00:00Z'},
    {observedAt:day+'T15:00:01Z'},{previousClose:0},{currency:'EUR'},{stale:true}]){
    blocked('QQQ quote change = 1%',context({...item,...invalid}));
  }
  blocked('QQQ quote = 101K',context(item));
  blocked('QQQ quote = 101 pp',context(item));
});

test('completed candle comparisons need the matching timeframe, symbol, unit and non-stale input',()=>{
  const candle={status:'completed',at:day+'T14:58:00Z',closedAt:generatedAt,close:101,open:100,
    indicators:{vwap:100,ema9:101,ema21:100},volume:450};
  const chart={id:'chart',symbol:'QQQ',timeframe:'2m',candles:[candle,{status:'unconfirmed',close:104}]};
  const context=overrides=>({day,generatedAt,chartSnapshots:[{...chart,...overrides}]});
  const prefix='QQQ 2m latest completed candle ';
  for(const claim of ['close minus VWAP = 1%','close minus VWAP = $1','EMA 9 minus EMA 21 = 1', 'open to close = $1']){
    const checks=verifyFigures(prefix+claim,context());
    assert.equal(checks.length,1);
    assert.ok(checks[0].passed&&checks[0].formula&&checks[0].at===candle.at);
  }
  for(const claim of ['volume = $450','close minus VWAP = 4%', 'open to close = 1 pp','EMA 9 minus EMA 21 = 1 bps'])blocked(prefix+claim,context());
  for(const change of [{symbol:'SPY'},{timeframe:'5m'},{vwapStatus:'stale'},{chartStatus:'stale'},
    {coverage:{hasGaps:true}},{candles:[{...candle,closedAt:day+'T15:02:00Z'}]}]){
    blocked(prefix+'close minus VWAP = 1%',context(change));
  }
});
