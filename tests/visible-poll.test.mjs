import {test} from 'node:test';
import assert from 'node:assert/strict';
import {visiblePoll} from '../src/visiblePoll.js';

function browser(t){
  const doc=new EventTarget();
  globalThis.document=doc;
  t.after(()=>{delete globalThis.document;});
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  return hidden=>{doc.hidden=hidden;doc.dispatchEvent(new Event('visibilitychange'));};
}

test('Short switches preserve the scan deadline, interrupted scans resume and hidden polling sleeps',t=>{
  const hide=browser(t);
  let reads=0,complete=true;
  const stop=visiblePoll(()=>reads++,60000,()=>complete);
  for(let i=0;i<3;i++){
    hide(true);
    t.mock.timers.tick(1000);
    hide(false);
  }
  assert.equal(reads,1);
  t.mock.timers.tick(57000);
  assert.equal(reads,2);
  complete=false;
  hide(true);hide(false);
  assert.equal(reads,3);
  complete=true;
  hide(true);t.mock.timers.tick(180000);
  assert.equal(reads,3);
  hide(false);
  assert.equal(reads,4);
  stop();
  hide(true);hide(false);t.mock.timers.tick(60000);
  assert.equal(reads,4);
});

test('A new minute or a live chart refreshes immediately, including initially hidden pages',t=>{
  const hide=browser(t);
  hide(true);
  let scans=0,charts=0;
  const stopScan=visiblePoll(()=>scans++,60000);
  const stopChart=visiblePoll(()=>charts++,5000);
  t.mock.timers.tick(49000);
  assert.deepEqual([scans,charts],[0,0]);
  hide(false);hide(true);hide(false);
  assert.deepEqual([scans,charts],[1,2]);
  hide(true);t.mock.timers.tick(1000);hide(false);
  assert.deepEqual([scans,charts],[2,3]);
  stopScan();stopChart();
});

test('a hidden feed sleeps through reconnects and resumes once with the latest clock',t=>{
  const hide=browser(t);
  globalThis.window=new EventTarget();
  t.after(()=>{delete globalThis.window;});
  let calls=0;
  const stop=visiblePoll(()=>calls++,5000);
  hide(true);
  window.dispatchEvent(new Event('online'));
  t.mock.timers.tick(3600000);
  assert.equal(calls,1);
  hide(false);
  t.mock.timers.tick(300);
  assert.equal(calls,2);
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new Event('online'));
  t.mock.timers.tick(300);
  assert.equal(calls,3);
  stop();
  window.dispatchEvent(new Event('online'));
  t.mock.timers.tick(60000);
  assert.equal(calls,3);
});

test('Returning to a completed scan keeps its deadline, while an expired or interrupted scan starts immediately',t=>{
  browser(t);
  let calls=0;
  const start=(previous,complete=true)=>visiblePoll(()=>calls++,60000,()=>complete,previous);
  const stop=start(2000);
  assert.equal(calls,0);
  t.mock.timers.tick(51999);
  assert.equal(calls,0);
  t.mock.timers.tick(1);
  assert.equal(calls,1);
  stop();
  start(59999)();
  start(61000,false)();
  start(63000)();
  assert.equal(calls,4);
});

test('a cached page restoration resumes readers once with or without a visibility transition',t=>{
  const hide=browser(t);
  globalThis.window=new EventTarget();
  t.after(()=>{delete globalThis.window;});
  const page=(type,persisted=true)=>window.dispatchEvent(Object.assign(new Event(type),{persisted}));
  let calls=0;
  const stop=visiblePoll(()=>calls++,60000);
  page('pageshow',false);
  t.mock.timers.tick(300);
  assert.equal(calls,1);
  page('pagehide');page('pageshow');
  t.mock.timers.tick(300);
  assert.equal(calls,2);
  page('pagehide');hide(true);hide(false);page('pageshow');
  t.mock.timers.tick(300);
  assert.equal(calls,3);
  hide(true);page('pagehide');page('pageshow');hide(false);
  t.mock.timers.tick(300);
  assert.equal(calls,4);
  stop();
  page('pagehide');page('pageshow');
  t.mock.timers.tick(300);
  assert.equal(calls,4);
});
