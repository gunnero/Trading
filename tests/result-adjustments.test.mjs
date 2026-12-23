import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeActivityPage} from '../server/portfolio-activity.mjs';
import {contributionBreakdown,performanceIndex,drawdownSummary,benchmarkComparison} from '../src/data/portfolio-planning.mjs';
import {groupResults,matchSaleFx,closedImpact,saleReference} from '../src/data/account-review.mjs';
import {ledgerReview} from '../src/data/expense-review.mjs';
import {adjustedNet} from '../src/data/cash-review.mjs';
import {fromMinor,translatedCloses,bankCandidates,bankSelections} from '../src/data/result-adjustments.mjs';

const date='2026-10-26',at=Date.parse(date+'T14:30Z');
const rates={byDate:{[date]:{USD:'50',EUR:'60'}}};
const apple={ticker:'AAPL_US_EQ',name:'Apple',isin:'US0378331005',priceCurrency:'USD',side:'SELL',brokerId:'1',id:7,currency:'EUR',at,realized:10};
const contribution=items=>groupResults({holdings:[]},contributionBreakdown(null,{items,complete:true}));

test('Prior holdings keep exact broker identity and currency. Missing sale attribution never becomes zero',()=>{
  const [row]=contribution([apple,{...apple,id:8,fxImpact:-3}]);
  assert.equal(row.sector,'Technology');
  assert.equal(row.foreignSales,2);
  assert.equal(row.instrumentCurrency,'USD');
  assert.equal(row.currency,'EUR');
  assert.equal(row.total,20);
  assert.equal(closedImpact(row,new Map()).value,null);
  const ref=saleReference(row.pending[0]);
  const amount=matchSaleFx([row],ref+',1.5');
  assert.deepEqual(closedImpact(row,amount),{covered:2,fromStatement:1,value:-1.5});
  assert.equal(row.total,20);
  assert.throws(()=>matchSaleFx([row],ref+',1.5\n'+ref+',2'));
  for(const changed of [{broker:'9'},{currency:'GBP'},{priceCurrency:'GBP'},{id:'11'},{at:at+1},{ticker:'OTHER'},{realized:11}])
    assert.throws(()=>matchSaleFx([row],saleReference({...row.pending[0],...changed})+',1.5'));
  assert.equal(contribution([{...apple,isin:'US0378331000'}])[0].sector,'Unclassified');
  assert.equal(contribution([apple,{...apple,isin:'US0378331000'}])[0].total,null);
  assert.equal(contribution([{...apple,currency:'EUR'},{...apple,currency:'GBP'}]).length,2);
  assert.equal(contribution([{...apple,priceCurrency:null}])[0].unknownPairs,1);
});
test('A broker cash conversion fee never substitutes for FX impact',()=>{
  const input={order:{instrument:{isin:apple.isin,currency:'USD'}},fill:{type:'TRADE',id:7,filledAt:new Date(at).toISOString(),
    quantity:-1,price:10,walletImpact:{currency:'EUR',realisedProfitLoss:5,taxes:[{name:'CURRENCY_CONVERSION_FEE',quantity:1,currency:'EUR'}]}}};
  const read=()=>normalizeActivityPage({items:[input],nextPagePath:null},at,()=>({...apple,id:123})).fills[0];
  assert.equal(read().fxImpact,undefined);
  assert.equal(read().isin,apple.isin);
  input.fill.walletImpact.fxImpact=0;
  assert.equal(read().fxImpact,0);
  input.fill.walletImpact.currency=null;
  assert.equal(read().fxImpact,undefined);
});

test('Skopje CFD close-day conversions preserve cents, round once per execution and require complete pairs',()=>{
  const close={at:Date.parse('2026-10-25T23:01Z'),currency:'EUR',result:-103};
  const source=translatedCloses([close],rates,date+',EUR,90,30');
  assert.equal(source.entries[0].date,date);
  assert.equal(source.total,'-1.24');
  assert.equal(source.entries[0].origin,'Dated NBRM rate');
  assert.equal(translatedCloses([close],{rates:rates.byDate[date]}).total,null);
  assert.equal(translatedCloses([close],{},date+',EUR,60,50').total,'-1.24');
  assert.equal(translatedCloses([close,{...close,result:null}],rates).total,null);
  assert.throws(()=>translatedCloses([close],{},date+',EUR,60,50\n'+date+',EUR,60,50'));
  assert.equal(fromMinor(Number.MAX_SAFE_INTEGER),'90071992547409.91');
  for(const amount of [-105,-43,-1,0,1,43,105,1000000]){
    for(const [n,d] of [[1,2],[631,575],[513,108]]){
      const expected=Math.sign(amount)*Math.floor((Math.abs(amount)*n+d/2)/d)/100;
      const converted=translatedCloses([{...close,result:amount}],{},[date,'EUR',n,d].join(','));
      assert.equal(Number(converted.total),expected);
    }
  }
});

test('Only selected bank costs and credits enter net. Duplicate costs, changed amounts and missing dates block',()=>{
  const charge={id:'charge',sourceKey:'fixture',bookingDate:date,date,amount:'-12',description:'Data',currency:'EUR',kind:'card',review:{activity:'cost',platform:'Vanquish'}};
  const credit={...charge,id:'credit',amount:'5',review:{activity:'refund',platform:'Vanquish'}};
  const schedule={...charge,id:'plan',description:'VANQUISH TRADER 1/3',settlementAmount:'-250'};
  const candidates=bankCandidates(ledgerReview([charge,credit,schedule,{...charge,id:'deposit',review:{activity:'deposit'}},{...credit,id:'mirror',settlementOnly:true}],rates),rates);
  assert.deepEqual(candidates.map(c=>c.usd),['-14.4','6','-5']);
  const entries=candidates.map(c=>({key:c.key,value:{booked:c.date,match:c.match,from:c.from,to:c.to,usd:c.usd}}));
  const run=(list=candidates,manual=[])=>bankSelections(list,entries,manual,date,date);
  assert.equal(run().total,'13.4');
  assert.equal(run().blocked.length,0);
  assert.equal(run(candidates,[{date,amount:'14.40'}]).blocked.length,1);
  assert.equal(run(candidates.slice(0,1)).blocked.length,2);
  assert.equal(run(candidates.map(c=>({...c,to:'64'}))).blocked.length,3);
  assert.equal(bankCandidates(ledgerReview([{...schedule,settlementAmount:null}],rates),rates)[0].usd,null);
  assert.ok(bankCandidates(ledgerReview([charge,{...charge,id:'other'}],rates),rates).every(c=>c.issue));
  assert.equal(adjustedNet('87',[{date,label:'Close',kind:'Commission',amount:'1',include:'yes'}],[]).net,'87');
});

test('Cash-neutral return, weighted flows, peak recovery and lookback use independent closed-form references',()=>{
  const day=86400000;
  const values=[100,210,189,210].map((value,i)=>({at:at+i*day,currency:'USD',value}));
  const ledger={values,complete:true,coveredThrough:at+day*3,flows:[{at:at+day/2,currency:'USD',type:'DEPOSIT',amount:100}]};
  const series=performanceIndex(ledger,'USD',0,at+day*3);
  assert.ok(Math.abs(series.ratePercent-100/15)<1e-10);
  assert.ok(Math.abs(series.points[2].value-96)<1e-10);
  const loss=drawdownSummary(series.points);
  assert.ok(Math.abs(loss.maxPercent+10)<1e-9);
  assert.equal(loss.recoveryDays,2);
  assert.equal(loss.underwaterDays,0);
  const prices={currency:'USD',points:values.map((v,i)=>({at:v.at,value:100+i*5}))};
  assert.ok(Math.abs(benchmarkComparison(ledger,'USD',prices,0,at+day*3).benchmarkPercent-15)<1e-9);
  const conflict={...ledger,values:[...values,{...values[1],value:200}]};
  assert.match(performanceIndex(conflict,'USD',0,at+day*3).reason,/Conflicting/);
  assert.match(benchmarkComparison(conflict,'USD',prices,0,at+day*3).reason,/Conflicting/);
  assert.match(performanceIndex({...ledger,flows:[{...ledger.flows[0],at:null}]},'USD').reason,/Undated/);
});
