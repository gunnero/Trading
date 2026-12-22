import test from 'node:test';
import assert from 'node:assert/strict';
import {patternHistory,personalReminders} from '../src/data/personal-reminders.mjs';

const now=Date.parse('2026-12-14T15:00:00Z'),leg={symbol:'QQQ',right:'C'};
const trade=(day,extra={})=>({account:'Demo',firm:'IBKR',position:'long',symbol:'QQQ',optionType:'CALL',tags:['Early entry'],
  entryAt:day+'T15:00:00Z',exitAt:day+'T15:05:00Z',review:{vwap:false},...extra});
const a=trade('2026-12-10'),b=trade('2026-12-11');
test('one day, partial fills, open records, other accounts, other sides and older trades do not create personal warnings',()=>{
  const rows=[a,a,trade('2026-10-01'),...[{review:{},tags:[]},{account:'Another'},{position:'short'},{optionType:'PUT'},{exitAt:null},{symbol:'SPY'}].map(v=>({...b,...v}))];
  assert.deepEqual(patternHistory(rows,leg,now).history,[]);
});
test('only matching current conditions warn, and only for reviewed sessions and selected side',()=>{
  const profile=patternHistory([a,b,b],leg,now);
  const checks=[{tone:'pass'},{tone:'pending'},{tone:'pass'},{tone:'fail'}];
  const setup={provider:'IBKR',timeframe:'2m',evidence:{candleStage:'retesting'}};
  const list=(data=setup,basis)=>personalReminders(profile,checks,data,profile.day,basis);
  assert.deepEqual(list().map(w=>[w.check,w.count]),[['vwap',2],['Early entry',2]]);
  assert.deepEqual(list({...setup,timeframe:'5m'}),[]);
  assert.deepEqual(list({...setup,liveFallback:true}),[]);
  assert.deepEqual(list({...setup,provider:'Yahoo Finance'}),[]);
  assert.deepEqual(list(setup,{side:'short'}),[]);
  assert.deepEqual(list(setup,{side:'long',account:'Other'}),[]);
});
