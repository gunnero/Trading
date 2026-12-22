import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ledgerReview,forecast,monthlyCosts} from '../src/data/expense-review.mjs';

test('statement comparison uses dated rates and flags duplicates without dropping records',()=>{
  const row={date:'2026-02-02',bookingDate:'2026-02-03',amount:'-121',currency:'EUR',description:'Test'};
  const results=ledgerReview([row,row],{byDate:{'2026-02-03':{EUR:'60',USD:'50'}}});
  assert.equal(results[0].usd,'-145.2');
  assert.ok(results[1].checks.includes('Possible repeat'));
  assert.equal(ledgerReview([row])[0].usd,null);
});
test('month-end forecasts preserve the original anchor and stay out of recorded expenses',()=>{
  const payment={date:'2026-01-31',amount:'10.25',label:'Data',repeat:'Monthly'};
  assert.deepEqual(forecast([payment],payment.date).map(c=>c.date),['2026-02-28','2026-03-31','2026-04-30']);
  assert.deepEqual(monthlyCosts([payment]),[['2026-01',{recurring:'10.25',oneTime:'0'}]]);
});
