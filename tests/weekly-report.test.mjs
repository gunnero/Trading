import {test} from 'node:test';
import assert from 'node:assert/strict';
import {weeklyReport} from '../src/data/weekly-report.mjs';
const day='2026-12-14';
const trade={account:'A',firm:'X',quantity:1,multiplier:100,entryAt:day+'T15:00Z',exitAt:day+'T15:05Z',entryPrice:2,exitPrice:3,fees:1,
  tags:['Early entry','Early entry'],review:{break:true,retest:true,ema:false}};
test('Weekly report separates journals, compares matching weekdays and counts issues once per close',()=>{
  const result=weeklyReport(day,[trade,trade,{...trade,exitAt:null},{...trade,exitAt:'2026-12-08T15:00Z'},
    {...trade,exitAt:'2026-12-07T15:00Z',fees:null}],[trade]);
  const [a,b]=result.accounts;
  assert.equal(result.from,day);
  assert.equal(a.current.stats.closed,2);
  assert.equal(a.prior.stats.closed,1);
  assert.equal(a.basis,'gross');
  assert.equal(b.basis,'net');
  assert.equal(a.current.problems.get('Early entry'),2);
  assert.equal(a.current.problems.get('EMA misaligned'),2);
  assert.equal(a.current.setups[0].stats.net,198);
  assert.equal(weeklyReport(day,[],[],true).to,'2026-12-13');
});
