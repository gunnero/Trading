import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchChartSurface} from '../src/chart-surface.js';

test('the same canvas repaints on page-cache return, pauses while frozen and releases on cleanup',t=>{
  const doc=new EventTarget(),win=new EventTarget();
  let resize,disconnect=false,tick=0,disposed=false,redraws=0;
  const frames=new Map();
  function paint(){
    const jobs=[...frames.values()];
    frames.clear();
    for(const fn of jobs)fn();
  }
  const page=(type,persisted=true)=>win.dispatchEvent(Object.assign(new Event(type),{persisted}));
  const mocks={
    document:doc,window:win,
    requestAnimationFrame(fn){frames.set(++tick,fn);return tick;},
    cancelAnimationFrame(id){frames.delete(id);},
    ResizeObserver:class{
      constructor(fn){resize=fn;}
      observe(){}
      disconnect(){disconnect=true;}
    }
  };
  for(const [k,v] of Object.entries(mocks)){
    const old=Object.getOwnPropertyDescriptor(globalThis,k);
    t.after(()=>{if(old)Object.defineProperty(globalThis,k,old);else delete globalThis[k];});
    globalThis[k]=v;
  }
  const canvas={width:800,height:500};
  const node={clientWidth:800,clientHeight:500,querySelectorAll:()=>[canvas]};
  const stop=watchChartSurface(node,{
    isDisposed:()=>disposed,dispose:()=>{disposed=true;},
    getWidth:()=>800,getHeight:()=>500,resize:()=>redraws++,
  });
  page('pageshow',false);resize();paint();
  assert.equal(redraws,0);
  page('pagehide');node.clientHeight=490;resize();paint();
  assert.equal(redraws,0);
  node.clientHeight=500;page('pageshow');resize();resize();paint();
  assert.equal(redraws,1);
  page('pagehide');doc.hidden=true;page('pageshow');paint();
  assert.equal(redraws,1);
  doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));paint();
  assert.equal(redraws,2);
  page('pageshow');stop();page('pageshow');
  assert.equal(frames.size,0);
  assert.ok(disposed&&disconnect);
  assert.deepEqual(canvas,{width:0,height:0});
});
