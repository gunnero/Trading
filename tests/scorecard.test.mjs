import test from 'node:test';
import assert from 'node:assert/strict';
import {scorecards} from '../src/data/scorecard.mjs';

const day='2026-12-14';
const a={id:'a',firm:'IBKR',account:'A',symbol:'QQQ',entryPrice:2,exitPrice:1,quantity:1,multiplier:100,fees:1,
  position:'long',entryAt:day+'T15:00Z',exitAt:day+'T15:10Z',entryExecutionId:'one'};
const b={...a,id:'b',entryAt:day+'T15:11Z',exitAt:null,exitPrice:null,entryExecutionId:'two'};
test('scorecard applies earlier results only, deduplicates entries and keeps sources separate',()=>{
  const limits={cooldown:5,entries:2,closes:1,loss:100,streak:1};
  const [workspace,card]=scorecards(day,[b],[b,a,{...a,id:'split'}],limits);
  assert.equal(workspace.total,1);
  assert.equal(card.entries,2);
  assert.equal(card.total,5);
  assert.equal(card.passed,1);
  const [uncertain]=scorecards(day,[],[{...a,fees:null},b],limits);
  assert.equal(uncertain.total,2);
  assert.equal(uncertain.rows.filter(r=>r.pass===null).length,3);
  const [later]=scorecards(day,[],[a,{...b,entryAt:day+'T15:15Z'}],{cooldown:5});
  assert.equal(later.passed,1);
});
test('only unique prior plans count, with reversed tests on short contracts',()=>{
  const plans=[{id:'a',matches:1,entry:2.1,stop:1.2},{id:'b',matches:2}];
  const [card]=scorecards(day,[],[a,b],{},plans);
  assert.equal(card.ambiguous,1);
  assert.deepEqual(card.rows.map(r=>r.pass),[true,false]);
  const [short]=scorecards(day,[],[{...a,position:'short'}],{},[{id:'a',matches:1,entry:2.1,stop:2.4}]);
  assert.deepEqual(short.rows.map(r=>r.pass),[false,true]);
  assert.equal(scorecards(day,[a],[],{},plans)[0].total,0);
});
