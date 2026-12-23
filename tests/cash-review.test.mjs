import {test} from 'node:test';
import assert from 'node:assert/strict';
import {statementDiff,paymentDates,installmentDates,adjustedNet,cfdTotals} from '../src/data/cash-review.mjs';

test('statement occurrences stay within the selected bank source and period',()=>{
  const row={date:'2026-12-01',amount:'-10.00',currency:'USD',description:'Card'};
  const args=[{kind:'card',key:'a'},[{...row,sourceKey:'a'},{...row,sourceKey:'b'},
    {...row,sourceKey:'a',amount:'4.00'},{...row,sourceKey:'a',date:'2026-11-28'}],'2026-12-01','2026-12-31'];
  const result=statementDiff([row,row],...args);
  assert.equal(result.matches,1);
  assert.deepEqual(result.issues.map(r=>r.reason),['Repeated in statement','Only in statement','Only in ledger']);
  assert.throws(()=>statementDiff([{...row,date:'2026-02-30'}],...args));
  assert.throws(()=>statementDiff([], ...args));
});

test('monthly transfers keep the original day across short months and project only unsettled installments',()=>{
  assert.deepEqual(paymentDates('2028-01-31',3),['2028-01-31','2028-02-29','2028-03-31']);
  assert.deepEqual(paymentDates('2028-02-30',3),[]);
  const rows=[1,2].map(i=>({kind:'card',id:String(i),sourceKey:'a',description:'VANQUISH TRADER '+i+'/4',
    amount:'-400',currency:'USD',date:'2026-12-10',bookingDate:i===1?'2026-12-31':'2027-01-31',settlementAmount:'-5000'}));
  assert.deepEqual(installmentDates(rows).map(p=>[p.amount,p.currency,p.date]),[
    ['-5000','MKD','2027-02-28'],['-5000','MKD','2027-03-31']]);
});

test('net excludes previously counted charges, commissions and unmatched accounts and refuses duplicates',()=>{
  const row={date:'2026-12-01',label:'Market data',amount:'7.22',account:'A',include:'yes'};
  const costs=[row,{...row,account:'B'},{...row,inResults:'yes'},{...row,kind:'Commission'}];
  assert.equal(adjustedNet('100.01',costs,['A']).net,'92.79');
  assert.equal(adjustedNet('100.01',[...costs,row],['A']).net,null);
  assert.equal(adjustedNet(null,costs,['A']).net,null);
});

test('CFD currencies remain separate and incomplete results suppress their subtotal',()=>{
  assert.deepEqual(cfdTotals([{currency:'GBP',result:930},{currency:'USD',result:0},
    {currency:'EUR',result:null},{currency:'GBP',result:-655}]),[
      {currency:'GBP',count:2,value:'2.75'},{currency:'USD',count:1,value:'0'},
      {currency:'EUR',count:1,value:null}
    ]);
});
