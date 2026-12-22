import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewKey,accountReview,unifiedJournal} from '../src/data/review-stats.mjs';
import {csvText,excelXml} from '../src/data/statement.mjs';
import {testSession} from '../src/data/strategy-test.mjs';
import {defaultRules} from '../src/data/scan-rules.mjs';
const day='2026-12-22';
const trade={id:'1',entryAt:day+'T15:00:00Z',exitAt:day+'T15:03:00Z',symbol:'SPY',optionType:'CALL',quantity:1,position:'long',
  firm:'IBKR',account:'A',strike:500,expiration:day,multiplier:100,fees:1,entryPrice:2,exitPrice:3};
test('review keeps accounts distinct and duplicate fills out of totals',()=>{
  const [a,b]=unifiedJournal([trade,{...trade,account:'B',fees:null}],[trade]);
  assert.equal(a.duplicates.length,1);
  const stats=accountReview(a.trades,[{key:reviewKey(trade),value:{emotion:'calm',grade:'80'}}]);
  assert.equal(stats.grade,80);
  assert.equal(stats.expectancy,99);
  assert.equal(stats.groups[0].sum,99);
  assert.equal(accountReview(b.trades,[]).basis,'gross');
});
test('exports preserve numbers and keep text inert',()=>{
  assert.match(csvText([[' =1+1',-2]]),/"' =1\+1",-2/);
  assert.match(excelXml([['<test>',-2]]),/&lt;test&gt;.*Number">-2/);
});
test('historical signals use complete 2m prefixes and the next open with costs',()=>{
  const start=Date.parse(day+'T14:30:00Z')/1000;
  const candles=Array.from({length:195},(_,i)=>({start,sessionDate:day,complete:true,timestamp:start+i*120,end:start+(i+1)*120,
    ohlc:i===0?[99,101,98,102]:i===1?[101,100.5,99.5,102]:[101,103,101,104]}));
  const history={candles,timeframe:'2m',status:'ok',observedThrough:start+23400};
  const run=()=>testSession(history,day,{sourceDate:day,zones:[{type:'S',low:99,high:100}]},
    {...defaultRules,ema:false,vwap:false},{spread:.1,fee:.1,slip:.1});
  assert.equal(run().net,1.5);
  candles[20].complete=false;
  assert.equal(run().reason,'Missing or repeated candles');
});
