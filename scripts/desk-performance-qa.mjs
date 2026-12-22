// Run against the built isolated app. DESK_ENGINE=webkit and DESK_CYCLES=1800
// exercise about an hour of two-second quote/return cycles on a WebKit host.
import {expect,webkit} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const children=pid=>{
  try{return readFileSync('/proc/'+pid+'/task/'+pid+'/children','utf8').trim().split(/\s+/).filter(Boolean);}
  catch{return [];}
};
function memory(pid){
  // Proportional resident memory of the browser process tree, excluding the test server.
  try{
    const pss=Number(readFileSync('/proc/'+pid+'/smaps_rollup','utf8').match(/^Pss:\s+(\d+)/m)[1]);
    return pss+children(pid).reduce((sum,id)=>sum+memory(id),0);
  }catch{return 0;}
}
const runtime=await testRuntime(),before=children(process.pid);
let browser;
try{
  browser=process.env.DESK_ENGINE==='webkit'?await webkit.launch({executablePath:process.env.DESK_WEBKIT}):await launchBrowser();
  const pid=children(process.pid).find(id=>!before.includes(id));
  const page=await browser.newPage({deviceScaleFactor:Number(process.env.DESK_SCALE||1),viewport:{width:1440,height:900}});
  const session=process.env.DESK_SESSION==='1';
  const cycles=session?26:Number(process.env.DESK_CYCLES||6),errors=[],samples=[],latencies=[];
  const metrics=session&&browser.browserType().name()==='chromium'?await page.context().newCDPSession(page):null;
  if(metrics)await metrics.send('Performance.enable');
  let interrupted=false;
  let requests=0,navigations=0,at=session?Date.parse('2026-12-14T14:30:00Z'):openAt;
  const step=session?900000:Number(process.env.DESK_STEP_MS||0);
  page.on('pageerror',err=>errors.push(err.message));
  page.on('crash',()=>errors.push('Page crashed'));
  page.on('request',r=>{if(r.isNavigationRequest()&&r.frame()===page.mainFrame())navigations++;});
  await page.clock.setFixedTime(new Date(at));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    if(interrupted)return route.fulfill({status:503,body:'Temporary interruption'});
    const chain=sampleChain('QQQ',p.get('expiry')||undefined,at,1,+p.get('center'));
    for(const c of chain.contracts){c.volume+=requests;c.ask+=(requests%5)/100;}
    requests++;
    return route.fulfill({json:chain});
  });
  let histories=0;
  await page.route('**/api/options/history?*',route=>{
    const p=new URL(route.request().url()).searchParams,frame=p.get('frame');
    const candles=Array.from({length:Math.floor(90/parseInt(frame))},(_,i)=>{
      const price=+(4+Math.sin(i*.33)*.43+i*.012).toFixed(2);
      return {timestamp:at/1000-5400+i*parseInt(frame)*60,ohlc:[price,price+(i%3?.05:-.08),price-.12,price+.1],volume:50+i%7*39};
    });
    candles.at(-1).volume+=++histories;
    return route.fulfill({json:{key:p.get('key'),frame,day:'2026-12-14',status:'ok',fetchedAt:new Date(at).toISOString(),candles}});
  });
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  await page.goto(runtime.url+'/#options/QQQ');
  await button(/^QQQ 612 Call/).click();
  const canvas=page.locator('.oc-canvas canvas').first();
  await expect(canvas).toBeVisible();
  const original=await canvas.elementHandle();
  if(process.env.DESK_SCALE){
    const scale=await canvas.evaluate(el=>el.width/el.getBoundingClientRect().width);
    expect(scale).toBeGreaterThan(0);
    expect(scale).toBeLessThanOrEqual(2.01);
  }
  // Some engines issue multiple initial document requests. Count only the test window.
  navigations=0;
  await page.evaluate(()=>{document.documentElement.dataset.qaSession='first';});
  const source=page.locator('.oc-source').filter({hasText:'IBKR options'}).first();
  interrupted=true;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(source).toContainText('Reconnecting · Cached');
  await expect(button('P/L calculator')).toBeVisible();
  interrupted=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(source).toContainText('IBKR options · Live');
  await expect(canvas).toBeVisible();
  const start=Date.now();
  for(let i=0;i<cycles;i++){
    const prior=requests;
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));
    });
    await page.waitForTimeout(100);
    if(step){
      at+=step;
      await page.clock.setFixedTime(new Date(at));
    }
    await page.evaluate(()=>{
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    await expect.poll(()=>requests).toBeGreaterThan(prior);
    await expect(button('P/L calculator')).toBeVisible();
    if(i%5===0){
      const priorHistory=histories;
      await button('Reload chart').click();
      await expect.poll(()=>histories).toBeGreaterThan(priorHistory);
    }
    if(i%3===0){
      const elapsed=await page.evaluate(async()=>{
        const button=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Compare');
        const start=performance.now();
        button.click();
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return performance.now()-start;
      });
      latencies.push(Math.round(elapsed));
      await expect(page.getByLabel('Contract 1')).toHaveValue(/612-C$/);
      await button('Close dialog').click();
    }
    await page.waitForTimeout(Number(process.env.DESK_PAUSE_MS||300));
    if(i%5===0||i===cycles-1){
      const sample={returns:i+1,requests,navigations,nodes:await page.locator('*').count(),
        pssMiB:pid?Math.round(memory(pid)/1024)||null:null,elapsedSeconds:Math.round((Date.now()-start)/1000)};
      if(metrics){
        await metrics.send('HeapProfiler.collectGarbage');
        const {metrics:values}=await metrics.send('Performance.getMetrics');
        const get=name=>values.find(v=>v.name===name).value;
        sample.heapMiB=Math.round(get('JSHeapUsedSize')/1048576);
        sample.listeners=get('JSEventListeners');
      }
      samples.push(sample);
      console.log(JSON.stringify(sample));
    }
  }
  expect(navigations).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.dataset.qaSession)).toBe('first');
  expect(await canvas.evaluate((el,initial)=>el===initial,original)).toBe(true);
  expect(errors).toEqual([]);
  expect(samples.at(-1).nodes).toBeLessThanOrEqual(samples[0].nodes+100);
  if(metrics){
    // Compare to a warmed page after both dialogs and the first chart reload.
    expect(samples.at(-1).heapMiB).toBeLessThanOrEqual(samples[1].heapMiB+8);
    expect(samples.at(-1).listeners).toBeLessThanOrEqual(samples[1].listeners+50);
  }
  if(session)expect(new Date(at).toISOString()).toBe('2026-12-14T21:00:00.000Z');
  if(process.env.DESK_SCALE){
    await page.locator('.desk-rail').getByRole('button',{name:'Overview',exact:true}).click();
    await expect.poll(()=>original.evaluate(el=>[el.isConnected,el.width,el.height])).toEqual([false,0,0]);
  }
  console.log('PASS',browser.browserType().name(),browser.version(),cycles,'simulated returns, selection intact, no reloads or page errors, compare click to second frame ms',JSON.stringify(latencies));
}finally{await browser?.close();await runtime.close();}
