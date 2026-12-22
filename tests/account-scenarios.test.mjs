import test from 'node:test';
import assert from 'node:assert/strict';
import {accountGaps,accountShock,sharedHoldings,ownerBalances} from '../src/data/account-scenarios.mjs';
const holding={isin:'US000',ticker:'AAA',quantity:5,value:500,instrumentCurrency:'EUR'};
const snapshot={currency:'USD',accountValue:1000,investmentsValue:500,cash:500,availableCash:200,holdings:[holding]};
const input={ticker:'AAA',transfer:100,market:-10,fx:10};
test('cash transfer, market shock and relative FX move apply once to the correct holding',()=>{
  assert.equal(Math.round(accountShock(snapshot,input).value),994);
  assert.equal(accountShock(snapshot,{...input,transfer:201}),null);
  assert.equal(accountShock({...snapshot,cash:null},input),null);
  assert.equal(accountShock({...snapshot,holdings:[]},input),null);
  assert.equal(accountGaps({...snapshot,cash:250}).value,250);
});
test('owner balances keep each currency distinct and exclude demo accounts',()=>{
  const accounts=[{id:1,personId:1,snapshot},{id:2,personId:2,snapshot},{id:3,personId:1,snapshot:{...snapshot,currency:'MKD'}},
    {id:4,personId:1,environment:'demo',snapshot}];
  assert.deepEqual(ownerBalances(accounts).map(g=>g.value),[1000,1000,1000]);
  assert.equal(sharedHoldings(accounts)[0].accounts.size,3);
});
