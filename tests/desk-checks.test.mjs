import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checks,checkContext,checkReport,cleanRun,observeReturns} from '../src/data/desk-checks.mjs';

const build='/assets/index-ABC12345.js';
const mac='Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15';
const at=Date.UTC(2026,11,10);
const initial={format:1,started:at,device:'Physical device',...checkContext(mac,build)};
test('Browser labels use the current document build and reported browser version only',()=>{
  assert.deepEqual(checkContext(mac,build),{browser:'Safari',version:'18.5',platform:'Mac',build:'ABC12345'});
  assert.equal(checkContext(mac,build,5).platform,'iPhone or iPad');
  for(const [expected,identifier] of [['Firefox','Firefox'],['Chrome','Chrome'],['Chrome','CriOS'],['Headless Chromium','HeadlessChrome'],['Edge','Chrome/100 Safari/1 Edg'],['Opera','Chrome/80 OPR']]){
    const result=checkContext('Mozilla Windows '+identifier+'/136.1.5 Safari/1','/assets/private.js?account');
    assert.equal(result.browser,expected);assert.equal(result.version,'136.1.5');assert.equal(result.build,null);
  }
  assert.deepEqual(checkContext('untrusted-agent',''),{browser:'Other',platform:'Other',version:null,build:null});
});
test('A result is manual, skipped is distinct, fabricated fields cannot reach the downloaded file',()=>{
  const data=cleanRun({...initial,step:'private',device:'leak',returns:2,token:'secret',outcomes:{overview:'Skipped',positions:'Fail',chain:'Pass',safari:'Pass'}});
  assert.equal(data.outcomes.safari,'Pending');
  assert.equal(data.step,'session');
  const report=checkReport({...data,contact:'sensitive',notes:'leak',outcomes:{...data.outcomes,overview:'Skipped',journal:'secret'}},at+10);
  assert.deepEqual(report.counts,{Pass:1,Fail:1,Skipped:1,Pending:checks.length-3});
  assert.equal(report.observedChainReturns,2);
  assert.equal(report.checks.find(r=>r.id==='reconnect').result,'Pending');
  assert.equal(report.checks.find(r=>r.id==='positions').result,'Fail');
  assert.doesNotMatch(JSON.stringify(report),/secret|sensitive|leak/);
  assert.equal(cleanRun({...initial,outcomes:{safari:'Pass'}}).outcomes.safari,'Pass');
  assert.equal(cleanRun({...initial,browser:'Chrome',outcomes:{safari:'Pass'}}).outcomes.safari,'Pending');
  assert.equal(cleanRun({...initial,format:0}),null);
  assert.throws(()=>checkReport(null));
});

test('App and tab returns count exactly once per visible focus cycle and stop on timeout or request',()=>{
  const win=new EventTarget(),doc=new EventTarget();
  let count=0,timeout,expired=false,focused=true;
  doc.hasFocus=()=>focused;
  win.location={hash:'#options/TEST'};
  win.setTimeout=(callback,delay)=>{assert.equal(delay,900000);timeout=callback;return 1;};
  win.clearTimeout=()=>{timeout=null;};
  const watch=()=>observeReturns(win,doc,()=>count++,()=>{expired=true;});
  const blur=()=>{focused=false;win.dispatchEvent(new Event('blur'));};
  const focus=()=>{focused=true;win.dispatchEvent(new Event('focus'));};
  const visible=show=>{doc.hidden=!show;doc.dispatchEvent(new Event('visibilitychange'));};
  const stop=watch();
  blur();visible(false);focus();assert.equal(count,0);
  visible(true);focus();assert.equal(count,1);
  blur();focus();assert.equal(count,2);
  blur();win.dispatchEvent(new Event('hashchange'));focus();assert.equal(count,2);
  win.location.hash='#settings/workspace';blur();focus();assert.equal(count,2);
  win.location.hash='#options';stop();blur();focus();assert.equal(count,2);
  watch();timeout();blur();focus();assert.equal(count,2);assert.equal(expired,true);
});

test('new acceptance steps start pending in a resumed checklist without replacing existing results',()=>{
  const run=cleanRun({...initial,outcomes:{session:'Pass',overview:'Pass',chain:'Fail'},step:'chain'});
  assert.equal(run.step,'chain');
  assert.equal(run.outcomes.session,'Pass');
  assert.equal(run.outcomes.chain,'Fail');
  for(const id of ['signin','levels','transfers','controls'])assert.equal(run.outcomes[id],'Pending');
  assert.equal(new Set(checks.map(([key])=>key)).size,checks.length);
});

test('a restored Options Chain tab counts one return even if the browser omits visibility events',()=>{
  const win=new EventTarget(),doc=new EventTarget();
  let count=0;
  win.location={hash:'#options'};
  win.setTimeout=()=>1;win.clearTimeout=()=>{};
  doc.hasFocus=()=>true;
  const stop=observeReturns(win,doc,()=>count++,()=>{});
  const event=(name,persisted=true)=>win.dispatchEvent(Object.assign(new Event(name),{persisted}));
  event('pagehide',false);event('pageshow',false);
  assert.equal(count,0);
  event('pagehide');event('pageshow');event('focus');
  assert.equal(count,1);
  event('blur');event('pagehide');doc.hidden=true;
  doc.dispatchEvent(new Event('visibilitychange'));event('pageshow');
  assert.equal(count,1);
  doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));event('focus');
  assert.equal(count,2);
  stop();event('pagehide');event('pageshow');
  assert.equal(count,2);
});

test('a frozen return counter expires before it can record a late restore',t=>{
  const win=new EventTarget(),doc=new EventTarget();
  t.mock.timers.enable({apis:['Date'],now:at});
  win.location={hash:'#options'};
  win.setTimeout=()=>1;win.clearTimeout=()=>{};
  doc.hasFocus=()=>true;
  let expired=0;
  observeReturns(win,doc,assert.fail,()=>expired++);
  win.dispatchEvent(Object.assign(new Event('pagehide'),{persisted:true}));
  t.mock.timers.tick(16*60000);
  win.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));
  win.dispatchEvent(new Event('focus'));
  assert.equal(expired,1);
});
