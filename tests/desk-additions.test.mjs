import test from 'node:test';
import assert from 'node:assert/strict';
import {changesSince,changesSnapshot} from '../src/data/desk-changes.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';

test('question comparisons match sessions, providers, dated zones and live pin midpoints',()=>{
  const sheet={instruments:{QQQ:{sourceDate:'2026-12-14',zones:[{low:610,high:611}]}}};
  const leg=sampleChain().contracts[0];
  const read=(price,provider='Fixture',at=openAt)=>changesSnapshot({QQQ:{status:'ok',quote:{price,observedAt:at,provider,sessionDate:'2026-12-14'}}},sheet,[leg],at);
  const before=read(609);
  assert.match(changesSince(before,read(612))[0].detail,/above/);
  assert.doesNotMatch(changesSince(before,read(612,'Other'))[0].detail,/above/);
  assert.match(changesSince(before,read(612))[2].detail,/→/);
  assert.equal(changesSince(before,read(612,'Fixture',openAt+16000))[2].price,null);
});

import {personalCoach} from '../src/data/personal-coach.mjs';
test('coach separates accounts, unknown checks and later entries',()=>{
  const row={symbol:'QQQ',firm:'IBKR',account:'private-a',review:{retest:false},entryAt:'2026-12-14T15:00:00Z',tags:['Early entry']};
  const prior={...row,entryAt:'2026-12-10T15:00:00Z'};
  const result=personalCoach([row,prior,{...row,review:{}},{...prior,account:'private-b'},{...row,entryAt:'2026-12-14T20:00:00Z'}],openAt);
  assert.equal(result.rows.length,2);
  assert.match(result.rows[0].title,/2 today vs 1 earlier/);
  assert.match(result.rows[0].detail,/Repeated today.*retest.*Early entry/);
  assert.match(result.rows[0].detail,/1\/1 missed vs 1\/1 missed/);
  assert.doesNotMatch(JSON.stringify(result),/private-/);
});

import {inboxRows} from '../src/data/desk-inbox.mjs';
test('inbox orders recorded hits and separates timed releases without marking anything read',()=>{
  const alert={confirmedAt:1000,unread:true};
  const rows=inboxRows({now:5000,setup:{alerts:[alert]},portfolio:{items:[{kind:'price',at:2000}]},
    local:[{label:'sample',hit:{at:3000,value:2}}],events:['estimated','cancelled'].map(status=>({impact:'High',date:new Date(6000).toISOString(),status}))});
  assert.deepEqual(rows.recent.map(r=>r.kind),['Contract','Price','Setup']);
  assert.equal(rows.upcoming.length,1);
  assert.equal(alert.unread,true);
});

import {scenarioGrid} from '../src/data/option-scenarios.mjs';
test('scenario matrix keeps premium changes independent of position P/L and respects expiry',()=>{
  const args={spot:100,strike:100,right:'P',hours:6,iv:20,rate:0,yieldPct:0,entry:1,contracts:2,fees:3,side:'short'};
  const input={move:1,points:5,elapsed:0};
  const grid=scenarioGrid(args,input);
  assert.deepEqual(grid.vols,[15,20,25]);
  assert.equal(grid.rows[2].cells[1].change,0);
  assert.ok(grid.rows[2].cells[2].change>0);
  assert.ok(scenarioGrid(args,{...input,elapsed:3}).rows[2].cells[1].change<0);
  const expiry=scenarioGrid(args,{...input,elapsed:6});
  assert.equal(expiry.rows[4].cells.length,1);
  assert.equal(expiry.rows[4].cells[0].value,2);
  assert.equal(expiry.rows[4].cells[0].pnl,-203);
  for(const patch of [{points:20},{move:50},{elapsed:-1},{elapsed:6.1}])
    assert.equal(scenarioGrid(args,{...input,...patch}),null);
});

import {closingReport,reportDay} from '../src/data/closing-report.mjs';
test('report appears at the scheduled options close until the next open, including early closes',()=>{
  const day=t=>reportDay(Date.parse(t));
  assert.equal(day('2026-12-14T21:14:59Z'),null);
  assert.equal(day('2026-12-14T21:15:00Z'),'2026-12-14');
  assert.equal(day('2026-11-27T18:14:00Z'),null);
  assert.equal(day('2026-11-27T18:15:00Z'),'2026-11-27');
  assert.equal(day('2026-11-29T19:00:00Z'),'2026-11-27');
  assert.equal(day('2026-11-30T14:29:00Z'),'2026-11-27');
  assert.equal(day('2026-11-30T14:30:00Z'),null);
  assert.equal(day('2030-04-01T21:30:00Z'),null);
});
test('closing report keeps accounts, review evidence, scan gaps and setup decisions distinct',()=>{
  const day='2026-12-14',trade={firm:'IBKR',account:'Sample',entryAt:day+'T16:00:00Z',quantity:1,multiplier:100,
    entryPrice:2,exitPrice:2.5,exitAt:day+'T17:00:00Z',fees:null,review:{break:true,retest:true,ema:true,vwap:true}};
  const rows=['skip',null,'wait','take'].map(decision=>({day,qualified:true,decision}));
  rows.push({day,qualified:false,decision:'skip'});
  const r=closingReport(day,[trade],[{...trade,review:{ema:false},fees:1},{...trade,exitAt:null,review:{}}],{rows});
  assert.equal(r.accounts.length,2);
  assert.equal(r.accounts[0].stats.net,null);
  assert.equal(r.accounts[0].passed,1);
  assert.equal(r.accounts[1].stats.net,49);
  assert.equal(r.accounts[1].failed,1);
  assert.equal(r.accounts[1].carried,1);
  assert.equal(r.accounts[1].incomplete,1);
  assert.equal(r.skipped.length,1);
  assert.equal(r.undecided.length,1);
  assert.equal(r.waiting.length,1);
  assert.equal(r.confirmed,4);
  assert.ok(r.actions.some(a=>a.includes('missing fees')));
  assert.ok(closingReport(day,[],[],false).actions.some(a=>a.includes('strategy history')));
});
