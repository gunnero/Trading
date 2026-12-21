import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDeskAlerts} from '../server/desk-alerts.mjs';
import {createDeskContext} from '../server/desk-context.mjs';
import {settle,releaseContext} from '../server/strategy-log.mjs';
import {openWorkspaceStore} from '../server/workspace.mjs';
import {tradeLevelContext} from '../src/data/journal-review.mjs';
import {importLevelList} from '../src/data/level-history.mjs';
import {evaluateRetest} from '../src/data/retests.mjs';
import {strategyStats,compareStrategies,executionStats} from '../src/data/strategy-stats.mjs';
import {day,start,scanWorkspace,history,paper} from './fixtures/strategy.mjs';
import {fixture} from './fixtures/journal.mjs';

function rig(t){
  const db=new DatabaseSync(':memory:');
  let count=0,calls=0;
  const now=()=>1000*(start+120*count+5);
  const data=scanWorkspace(),workspace=()=>data;
  const market={setupHistory:async symbol=>{calls++;return history(symbol,count);}};
  const alerts=createDeskAlerts({db,workspace,market,now});
  t.after(()=>{alerts.close();db.close();});
  alerts.change({action:'enable'});
  return {data,market,now,workspace,alerts,log:alerts.strategy,calls:()=>calls,
    async tick(n){count=n;await alerts.tick();}};
}
test('Repeated closes touching two instruments create one observation per break, then expire',async t=>{
  const {alerts,log,tick}=rig(t);
  for(let i=3;i<=22;i++)await tick(i);
  assert.equal(alerts.read().unread,2);
  const {rows}=log.read();
  assert.equal(rows.length,2);
  assert.equal(rows[0].confirmedAt,start+360);
  assert.equal(rows[0].paper,null);
  assert.equal(rows[0].outcome.bars[0].timestamp,start+480);
  assert.equal(rows[0].outcome.bars.at(-1).end,start+840);
  const instrument={zones:[{type:'S',low:100,high:101}]};
  assert.equal(evaluateRetest(instrument,day,history('SPY',6)).stage,'expired');
  const next=history('SPY',8);
  Object.assign(next.bars[5],{close:99,low:98});
  const fresh=evaluateRetest(instrument,day,next);
  assert.equal(fresh.breakAt,start+840);
  assert.equal(fresh.stage,'confirmed');
});
test('No current levels and missing history are visible independently of a healthy scan',async t=>{
  const {data,alerts,tick,calls,market}=rig(t);
  data.levelText=data.levelText.replace(day,'2026-12-09');
  await tick(3);
  assert.equal(calls(),0);
  assert.equal(alerts.read().scanState,'empty');
  assert.equal(alerts.read().coverage.eligible,0);
  data.levelText=scanWorkspace().levelText;
  market.setupHistory=async symbol=>symbol==='SPY'?history(symbol,3):null;
  await tick(4);
  assert.equal(alerts.read().scanState,'partial');
  assert.equal(alerts.read().coverage.unavailable,1);
  assert.equal(alerts.read().coverage.through,start+360);
  alerts.change({action:'disable'});
  assert.equal(alerts.read().coverage,null);
});
test('Future-only paper reservations cap daily setups, retain costs and never overwrite a stale decision',async t=>{
  const {log,tick}=rig(t);
  assert.throws(()=>log.change({action:'settings',settings:paper}),{status:400});
  assert.throws(()=>log.change({action:'settings',confirmed:true,settings:{...paper,risk:2000}}),{status:400});
  log.change({action:'settings',settings:paper,confirmed:true});
  await tick(3);
  assert.equal(log.read().rows.filter(row=>row.limited).length,1);
  const row=log.read().rows.find(r=>r.paper);
  const input={action:'decision',id:row.id,decision:'skip',comment:'wait'};
  log.change(input);
  assert.throws(()=>log.change(input),{status:409});
  log.change({action:'settings',settings:{...paper,enabled:false}});
  await tick(6);
  assert.equal(log.read().rows[0].outcome.move,undefined);
  await tick(7);
  const results=log.read().rows;
  const saved=results.find(r=>r.paper);
  assert.equal(saved.decision,'skip');
  assert.equal(saved.outcome.simulation.shares,9);
  assert.equal(saved.outcome.simulation.fees,1);
  assert.ok(saved.outcome.simulation.net<saved.outcome.simulation.gross);
  assert.equal(strategyStats(results).simulated,1);
  assert.equal(compareStrategies(results,'decision').length,2);
});
test('A gap, provider switch, or return from the wrong listing never supplies an outcome',async t=>{
  const {log,tick,now}=rig(t);
  await tick(3);
  const row={...log.read().rows[0],outcome:null};
  await tick(7);
  const data=history(row.listing,7);
  assert.equal(settle(row,{...data,provider:'Different'},now()),null);
  assert.equal(settle(row,{...data,symbol:'Wrong'},now()),null);
  assert.equal(settle(row,{...data,bars:data.bars.slice(1,-1)},now()),null);
  assert.equal(settle(row,{...data,bars:data.bars.filter((_,i)=>i!==5)},now()),null);
  data.bars[5].low=99;
  assert.equal(settle({...row,paper},data,now()).simulation.reason,'Zone stop');
  data.bars[4].low=98;
  data.bars[4].open=99;
  assert.equal(settle({...row,paper},data,now()).simulation.status,'skipped');
});
test('Conflicts are comparison data only. Coaching uses local sources without trade notes',async t=>{
  const {market,workspace,now,log,tick,alerts,data}=rig(t);
  market.setupHistory=async symbol=>history(symbol,3,{conflict:true});
  await tick(3);
  assert.equal(alerts.read().unread,0);
  assert.equal(log.read().rows.length,2);
  assert.equal(strategyStats(log.read().rows).confirmed,0);
  data.journal={trades:[fixture({tags:['Early entry'],notes:'hidden'})]};
  assert.equal(executionStats(data.journal.trades)[0].early,1);
  const context=createDeskContext({workspace,now,strategy:log});
  for(const prompt of ['Compare SPY and QQQ strategy performance','Coach me on my mistakes','Show my paper trades']){
    const response=await context(prompt);
    assert.equal(response.localOnly,true);
    assert.equal(response.sources[0].id,'strategy');
    if(prompt.includes('paper')){
      assert.match(response.sources[0].message,/0 paper reservations/);
      assert.equal(response.sources.some(source=>source.id==='coach'),false);
    }
    assert.equal(JSON.stringify(response).includes('hidden'),false);
  }
});
test('Event cohorts distinguish missing, estimated and timed events',()=>{
  const event={country:'US',title:'Core CPI',calendarDate:day,date:new Date(start*1000).toISOString()};
  const context=event=>releaseContext({status:'ok',data:{events:[event]}},day,(start+120)*1000);
  assert.equal(context(event),'CPI · first 30 min');
  assert.equal(context({...event,status:'estimated'}),'Release time uncertain');
  assert.equal(releaseContext(null,day,start*1000),'Calendar unavailable');
});
test('Historical evidence survives the five-sheet window, correction, failed save and restart',t=>{
  const directory=mkdtempSync(join(tmpdir(),'desk-archive-'));
  let store=openWorkspaceStore({directory});
  t.after(()=>{store.close();rmSync(directory,{recursive:true,force:true});});
  let state=store.read();
  for(const date of [day,day,'2026-12-11','2026-12-14','2026-12-15','2026-12-16','2026-12-17']){
    const data=importLevelList(state.data,'LVLS '+date+'\nQQQ|30min|S '+(state.revision?'120':'101')+'-100');
    state=store.save(data,state.revision);
  }
  assert.throws(()=>store.save(state.data,0),{status:409});
  store.close();store=openWorkspaceStore({directory});
  const archive=store.archive.history(day);
  assert.equal(archive.versions.length,2);
  const trade={entryAt:day+'T15:00:00Z',symbol:'QQQ'};
  assert.equal(tradeLevelContext(trade,state.data).status,'missing');
  archive.versions[1].saved=day+'T14:00:00Z';
  archive.versions[0].saved=day+'T16:00:00Z';
  const reviewed=tradeLevelContext(trade,state.data,archive);
  assert.equal(reviewed.instrument.zones[0].high,101);
  assert.equal(reviewed.knownAtEntry,true);
  assert.equal(tradeLevelContext({...trade,entryAt:day+'T13:00:00Z'},state.data,archive).knownAtEntry,false);
});

test('First entry checks survive a later loss of trade history without changing the workspace',async t=>{
  const {reviewEvidence}=await import('../server/review-evidence.mjs');
  const {reviewTrades,reviewDay,reviewLevels,reviewHistory}=await import('./fixtures/session-review.mjs');
  const directory=mkdtempSync(join(tmpdir(),'desk-grades-'));
  const db=new DatabaseSync(':memory:'),store=openWorkspaceStore({directory});
  t.after(()=>{db.close();store.close();rmSync(directory,{recursive:true,force:true});});
  const trades=reviewTrades();
  store.save({...store.read().data,watchText:'###STOCKS,NASDAQ:AMD',levelText:reviewLevels,journal:{version:1,trades}},0);
  const capture=reviewEvidence(db,store,()=>[]);
  const records=capture({...reviewHistory(),provider:'Fixture'},'NASDAQ:AMD',reviewDay);
  assert.equal(records.length,2);
  assert.equal(records.filter(row=>row.checks.every(check=>check.passed)).length,1);
  assert.deepEqual(capture({status:'unavailable'},'NASDAQ:AMD',reviewDay),records);
  assert.deepEqual(capture({status:'unavailable'},'NYSE:AMD',reviewDay),[]);
  assert.equal(store.read().revision,1);
});

test('A fresh recovery from a quote conflict retains first evidence and alerts only once',async t=>{
  const {market,log,alerts,tick}=rig(t);
  market.setupHistory=async symbol=>{
    const data=history(symbol,3);
    // The latest price conflicts with EMA but still holds the edge.
    data.bars[2].indicators.ema21=101.1;
    data.bars[2].indicators.ema9=101.15;
    data.quote.price=101.05;
    return data;
  };
  await tick(3);
  assert.equal(alerts.read().unread,0);
  assert.equal(log.read().rows[0].qualified,false);
  market.setupHistory=async symbol=>history(symbol,4);
  await tick(4);
  await tick(4);
  assert.equal(alerts.read().unread,2);
  assert.equal(log.read().rows.length,2);
  assert.equal(log.read().rows[0].initialConflict.quote,101.05);
  assert.equal(log.read().rows[0].start,start+5*120);
});

test('A stopped full-state backup restores workspace, evidence, paper settings and encrypted secrets together',async t=>{
  const {cpSync}=await import('node:fs');
  const {openAuthStore}=await import('../server/auth.mjs');
  const {createStrategyLog}=await import('../server/strategy-log.mjs');
  const root=mkdtempSync(join(tmpdir(),'desk-restore-'));
  const source=join(root,'source'),directory=join(root,'restored');
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const auth=openAuthStore({directory:source}),store=openWorkspaceStore({directory:source});
  try{
    auth.db.prepare('UPDATE owner SET totp=? WHERE id=1').run(auth.encrypt('test only'));
    store.save({...store.read().data,...scanWorkspace()},0);
    createStrategyLog(auth.db).change({action:'settings',settings:paper,confirmed:true});
  }finally{auth.close();store.close();}
  cpSync(source,directory,{recursive:true});
  const copy=openAuthStore({directory}),workspace=openWorkspaceStore({directory});
  try{
    assert.equal(copy.decrypt(copy.owner().totp),'test only');
    assert.equal(workspace.read().revision,1);
    assert.equal(workspace.archive.history(day).versions.length,1);
    assert.equal(createStrategyLog(copy.db).read().settings.fee,paper.fee);
  }finally{workspace.close();copy.close();}
});

test('Breaking back inside the zone expires the retest even if a new touch holds',()=>{
  const bars=history('QQQ',5);
  bars.bars[3].close=100.8;
  const instrument={zones:[{type:'S',low:100,high:101}]};
  const result=evaluateRetest(instrument,day,bars);
  assert.equal(result.lostSide,true);
  assert.equal(result.stage,'expired');
  assert.equal(result.confirmedAt,start+360);
});

test('A bearish simulation respects a gap beyond its stop and charges both sides',()=>{
  const source=history('QQQ',7);
  const row={start:start+480,day,step:120,listing:'QQQ',provider:source.provider,
    frame:'2m',zone:{low:101.5,high:102},direction:'bearish',paper};
  Object.assign(source.bars[5],{open:104,high:105});
  const result=settle(row,source,source.through*1000).simulation;
  assert.equal(result.reason,'Zone stop');
  assert.equal(result.fees,1);
  assert.equal(result.exit,104*1.0005);
  assert.ok(result.net < -paper.risk);
});

test('setup invalidation follows a confirmed break once and leaves the original evidence unchanged',async t=>{
  const {alerts,market,tick,log}=rig(t);
  await tick(3);
  market.setupHistory=async symbol=>{
    const data=history(symbol,4);
    if(symbol==='QQQ')data.bars.at(-1).indicators.vwap=102;
    else data.status='unavailable';
    return data;
  };
  await tick(4);await tick(4);
  const feed=alerts.read();
  assert.equal(feed.alerts.length,3);
  assert.match(feed.alerts[0].reason,/lost session VWAP/);
  assert.equal(feed.alerts[0].symbol,'QQQ');
  assert.ok(feed.alerts.some(a=>a.id===feed.alerts[0].originalId));
  assert.equal(log.read().rows.length,2);
});
