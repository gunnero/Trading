import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readScanRules} from '../server/scan-rules.mjs';
import {createDeskAlerts} from '../server/desk-alerts.mjs';
import {openWorkspaceStore} from '../server/workspace.mjs';
import {reviewEvidence} from '../server/review-evidence.mjs';
import {defaultRules} from '../src/data/scan-rules.mjs';
import {reviewTrade,tradeLevelContext} from '../src/data/journal-review.mjs';
import {currentOverlaps,archivedFrames} from '../src/data/level-confluence.mjs';
import {parseLevels} from '../src/data/market.js';
import {start,scanWorkspace,history} from './fixtures/strategy.mjs';
import {reviewTrades,reviewDay,reviewLevels,reviewHistory} from './fixtures/session-review.mjs';

const custom={...defaultRules,ema:false,vwap:false,confirm:2};
function storage(t){
  const directory=mkdtempSync(join(tmpdir(),'desk-rule-evidence-'));
  const db=new DatabaseSync(join(directory,'test.sqlite'));
  t.after(()=>{db.close();rmSync(directory,{recursive:true,force:true});});
  const write=list=>writeFileSync(join(directory,'scan-rules.json'),JSON.stringify(list));
  return {db,directory,write};
}
test('Current overlaps compare all frames with exact date and identity, only by request',()=>{
  const item=parseLevels(reviewLevels).instruments.AMD;
  const header='LVLS '+reviewDay+'\n',hour=header+'AMD|1h|D 101.5-100.5';
  const archive={day:reviewDay,versions:[{levelText:hour},{levelText:hour},{levelText:reviewLevels},
    {levelText:hour,levelSourceDates:{AMD:'2026-10-25'}}]};
  const earlier=archivedFrames(item,reviewDay,archive);
  assert.equal(earlier.length,1);
  const matches=currentOverlaps(item,reviewDay,header+'AMD|daily|G 100.5-100.4',earlier);
  assert.equal(matches.length,3);
  assert.deepEqual(matches[0],{low:100.5,high:101,selected:'S',comparison:'D',first:'4 h',second:'1 h'});
  assert.throws(()=>currentOverlaps(item,reviewDay,hour,earlier),/per timeframe/);
  for(const text of [hour.replace('AMD','QQQ'),hour.replace('D 101','FUT|D 101'),hour.replace('26-10-26','26-10-25')])
    assert.throws(()=>currentOverlaps(item,reviewDay,text));
});
test('Alerts honor multiple confirmation closes, optional indicator checks and frozen version',async t=>{
  const {db,write}=storage(t);
  const first={id:1,at:new Date(start*1000).toISOString(),rules:custom};
  write([first]);
  let count=0;
  const alerts=createDeskAlerts({db,workspace:scanWorkspace,market:{setupHistory:async symbol=>history(symbol,count,{conflict:true})},now:()=>(start+120*count+5)*1000});
  try{
    alerts.change({action:'enable'});
    count=3;await alerts.tick();assert.equal(alerts.read().unread,0);
    count=4;await alerts.tick();assert.equal(alerts.read().unread,2);
    assert.deepEqual(alerts.read().alerts[0].ruleVersion,first);
    assert.deepEqual(alerts.strategy.read().rows[0].ruleVersion,first);
    write([first,{id:2,at:new Date((start+490)*1000).toISOString(),rules:defaultRules}]);
    count=5;await alerts.tick();assert.equal(alerts.read().unread,2);
    assert.deepEqual(alerts.read().alerts[0].ruleVersion,first);
  }finally{alerts.close();}
});
test('Entry evidence pins saved settings before entry even during a chart outage',async t=>{
  const {db,directory,write}=storage(t);
  const first={id:1,at:reviewDay+'T13:00:00Z',rules:custom};
  write([first,{id:2,at:reviewDay+'T14:25:00Z',rules:defaultRules}]);
  const store=openWorkspaceStore({directory});
  try{
    const trade=reviewTrades()[0];
    store.save({...store.read().data,watchText:'###STOCKS,NASDAQ:AMD',levelText:reviewLevels,journal:{version:1,trades:[trade]}},0);
    const capture=reviewEvidence(db,store,()=>[]);
    const [saved]=capture({status:'unavailable'},'NASDAQ:AMD',reviewDay);
    assert.deepEqual(saved.ruleVersion,first);
    write([]);
    const evidence=capture(reviewHistory(),'NASDAQ:AMD',reviewDay);
    assert.deepEqual(evidence[0].snapshot.ruleVersion,first);
    const levels=tradeLevelContext(trade,store.read().data,store.archive.history(reviewDay));
    assert.equal(reviewTrade(trade,reviewHistory(),levels).status,'matched');
    const review=reviewTrade(trade,{...reviewHistory(),evidence},levels);
    assert.equal(review.checks.length,4);
    assert.equal(review.checks.find(c=>c.id==='retest').passed,false);
    assert.deepEqual(review.checks,evidence[0].checks);
  }finally{store.close();}
});
test('Malformed histories fail closed',async t=>{
  const {directory,write}=storage(t);
  write([{id:1,at:'2026-10-26T13:30:00Z',rules:{...defaultRules,confirm:12}}]);
  await assert.rejects(readScanRules(directory));
});
