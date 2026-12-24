import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFlexReport,mergeFills,matchFills} from '../server/ibkr-flex.mjs';
import {execution,report,FLEX_CONFIG} from './fixtures/ibkr-flex.mjs';
import {journalStats,tradeResult,localStamp,totalFees} from '../src/data/journal.mjs';
import {reportRows,reportSeries,summarizeReport} from '../src/data/journal-reports.mjs';
import {fixture} from './fixtures/journal.mjs';
import {accountReview} from '../src/data/review-stats.mjs';
import {summarizeLots} from '../src/data/position-review.mjs';
import {positionRuns} from '../src/data/journal-insights.mjs';
import {ledgerReview} from '../src/data/expense-review.mjs';
import {bankCandidates,bankSelections,translatedCloses} from '../src/data/result-adjustments.mjs';
import {accountPerformance} from '../src/data/portfolio-history.mjs';
import {monthlyReturn,monthBounds} from '../src/data/portfolio-insights.mjs';
import {performanceIndex,benchmarkComparison} from '../src/data/portfolio-planning.mjs';

const closeTo=(actual,expected)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-9,
  'Expected '+expected+', received '+actual);

// Synthetic Flex statement. Four contracts at $2.34 cost $936 plus two
// cents in fees. Sell one at $2.35 and one at $2.3302. Gross proceeds
// $468.02 less $468 basis and $0.01 of opening fees leave $0.01 net.
test('FIFO partial exits reconcile to the same cent across the journal, day review and active position',()=>{
  const exit=(id,price,time)=>execution({ibExecID:id,ibOrderID:id,buySell:'SELL',openCloseIndicator:'C',
    quantity:'-1',tradePrice:price,dateTime:'20261124;'+time,ibCommission:'0'});
  const rows=[execution({quantity:'4',ibCommission:'-0.02'}),exit('102','2.35','105215'),exit('103','2.3302','120015')];
  const fills=parseFlexReport(report(rows),FLEX_CONFIG).fills;
  const {journal:{trades}}=matchFills(mergeFills([],fills));
  const [first,second,open]=trades;
  assert.equal(localStamp(first.entryAt),'2026-11-24T16:46:15');
  assert.equal(tradeResult(first).seconds,360);
  assert.deepEqual([first.fees,second.fees,open.fees],[.005,.005,.01]);
  const stats=journalStats(trades),[run]=positionRuns(trades);
  assert.deepEqual([stats.closed,stats.gross,stats.fees,stats.net],[2,.02,.01,.01]);
  assert.deepEqual([run.remaining,run.gross,run.fees,run.net],[2,.02,.01,.01]);
  assert.equal(accountReview(trades,[]).positive,1);
  const [position]=summarizeLots(trades.map(t=>({...t,...tradeResult(t)})),2.44);
  assert.deepEqual([position.remaining,position.gross,position.commissions,position.realized],[2,.02,.01,.01]);
  closeTo(position.unrealized,20);
  const missing=trades.map(t=>({...t,...tradeResult(t),fees:null}));
  assert.equal(summarizeLots(missing,2.44)[0].realized,null);
  const credit=trades.map(t=>({...t,fees:-.005,position:'short'})).map(t=>({...t,...tradeResult(t)}));
  const [short]=summarizeLots(credit,2.44);
  assert.deepEqual([short.gross,short.commissions,short.realized],[-.02,-.01,-.01]);
  closeTo(short.unrealized,-20);
});

test('signed decimal fee subtotals round once across allocations and report buckets',()=>{
  for(const sign of [1,-1]){
    const trades=Array.from({length:11},(_,i)=>fixture({id:'fee-'+i,firm:'IBKR',source:'import',
      fees:sign*1.005,exitPrice:2.42,exitAt:'2026-10-26T15:23:'+String(i).padStart(2,'0')+'Z'}));
    const stats=journalStats(trades),rows=reportRows(trades),expected=sign*11.06;
    assert.deepEqual([stats.fees,stats.net,stats.series[0].net],[expected,-expected,-expected]);
    assert.equal(summarizeReport(rows,'net').total,-expected);
    assert.equal(reportSeries(rows.map(row=>({rows:[row]})),'net').at(-1).cumulative,-expected);
    assert.equal(positionRuns(trades)[0].fees,expected);
    assert.equal(totalFees([{fees:sign*.00499999},{fees:sign*1e-8}]),sign*.01);
    assert.equal(totalFees([{fees:sign*.005},{fees:-sign*1e-8}]),0);
  }
});

test('booking day expenses and refunds require a USD denominator, including MKD installments',()=>{
  const date='2026-11-30',charge={date,bookingDate:date,amount:'-250',currency:'MKD',kind:'card',
    id:'a',description:'Subscription',review:{activity:'cost',platform:'IBKR'}};
  const rows=[charge,{...charge,id:'b',currency:'EUR',amount:'-100',description:'Subscription 2/3',settlementAmount:'-250'},
    {...charge,id:'c',currency:'EUR',amount:'10',review:{...charge.review,activity:'refund'}}];
  const candidates=fixings=>{
    const fx={byDate:{[date]:fixings}};
    return bankCandidates(ledgerReview(rows,fx),fx);
  };
  const valid=candidates({EUR:'60',USD:'50'});
  assert.deepEqual(valid.map(c=>c.usd),['-5','-5','12']);
  const entries=valid.map(({key,match,usd,from,to})=>({key,value:{booked:date,match,usd,from,to}}));
  assert.equal(bankSelections(valid,entries,[],date,date).total,'-2');
  for(const rates of [undefined,{EUR:'60'},{EUR:'60',USD:'0'}]){
    const missing=candidates(rates);
    assert.ok(missing.every(c=>c.usd===null&&c.issue));
    assert.equal(bankSelections(missing,entries,[],date,date).blocked.length,3);
  }
  const usd={...charge,currency:'USD',amount:'-2.04'};
  assert.equal(bankCandidates(ledgerReview([usd],{}),{})[0].usd,'-2.04');
});

test('signed half cents use the correct dated fixing on either side of the Skopje clock change',()=>{
  const fx={byDate:{'2026-10-25':{EUR:'60',USD:'40'},'2026-10-26':{EUR:'60',USD:'50'}}};
  const rows=['2026-10-24T22:01Z','2026-10-25T22:59Z','2026-10-25T23:01Z']
    .map((time,i)=>({at:Date.parse(time),currency:'EUR',result:[-101,101,101][i]}));
  const {entries,total}=translatedCloses(rows,fx);
  assert.deepEqual(entries.map(r=>r.usd),['-1.52','1.52','1.21']);
  assert.equal(total,'1.21');
});

const day=86400000,at=Date.parse('2026-11-24T21:00:00Z');
const value=(at,value)=>({at,value,currency:'USD'});
const movement=(at,amount,type='DEPOSIT')=>({at,amount,type,currency:'USD'});
const bounds={from:at,to:at+2*day+1};
const ledger={complete:true,coveredThrough:at+2*day,values:[value(at,1000),value(at+2*day,1430)],
  flows:[movement(at,1000),movement(at+day,200),movement(at+day,3,'INTEREST_ON_FREE_CASH'),movement(at+day,-2,'FEE')]};

test('a statement with dated cash flows distinguishes MWRR from Modified Dietz and keeps interest and fees in the balance',()=>{
  // 1,000 * 1.10² + 200 * 1.10 = 1,430. Linked Dietz on the two
  // observations has capital 1,000 + 200/2 and gain 230.
  const monthly=monthlyReturn(ledger,'USD',bounds,ledger.coveredThrough);
  const all=accountPerformance(ledger.values,ledger.flows,'USD','MAX',ledger.coveredThrough);
  assert.deepEqual([monthly.netFunding,monthly.amount,all.netDeposits,all.totalReturn],[200,230,1200,230]);
  closeTo(monthly.ratePercent,21);
  closeTo(all.ratePercent,21);
  closeTo(performanceIndex(ledger,'USD',0,ledger.coveredThrough).ratePercent,230/1100*100);
  for(const amount of [-50,50]){
    const flows=[...ledger.flows,movement(ledger.coveredThrough,amount,'WITHDRAW')];
    assert.equal(monthlyReturn({...ledger,flows},'USD',bounds,ledger.coveredThrough).amount,280);
  }
  const march=monthBounds('2026-03','Europe/Skopje');
  assert.equal(march.to-march.from,31*day-3600000);
});

test('missing or conflicting data cannot create account gains or a recorded monthly result',()=>{
  const invalid=[{values:[...ledger.values,value(at,999)]},{values:[value(at,null),...ledger.values.slice(1)]},
    ...[movement(null,15),movement(at+day,null),movement(at+day,-10),movement(at+day,null,'WITHDRAW')]
      .map(row=>({flows:[...ledger.flows,row]}))];
  for(const patch of invalid){
    const input={...ledger,...patch};
    const month=monthlyReturn(input,'USD',bounds,input.coveredThrough),all=accountPerformance(input.values,input.flows,'USD','MAX',input.coveredThrough);
    assert.equal(month.coverage,'unavailable');
    assert.equal(month.amount,null);
    assert.equal(all.amount,null);
    assert.equal(all.ratePercent,null);
    assert.equal(performanceIndex(input,'USD',0,input.coveredThrough).points.length,0);
  }
  const duplicate={...ledger,values:[...ledger.values,{...ledger.values[0],estimated:true}]};
  assert.equal(monthlyReturn(duplicate,'USD',bounds,duplicate.coveredThrough).coverage,'recorded');
});

test('the closest available benchmark close wins over an older reading without looking forward',()=>{
  const points=[value(at-day,70),value(at,100),value(at+2*day,110),value(at+2*day+1,999)];
  const compare=points=>benchmarkComparison(ledger,'USD',{currency:'USD',points},0,ledger.coveredThrough);
  const run=compare([...points].reverse());
  assert.equal(run.benchmarkStart,at);
  assert.equal(run.benchmarkEnd,at+2*day);
  closeTo(run.benchmarkPercent,10);
  assert.match(compare([...points,value(at,90)]).reason,/Conflicting benchmark/);
  assert.equal(compare([value(at+1,123),points[2]]).points.length,0);
  assert.equal(compare([points[0],points[1]]).points.length,0);
});
