// Run after npm run build. Timings include browser automation and local fixtures.
// No production sessions, raw URLs, request bodies or account data in the report.
import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const requests=new Map(),api=[],pages=[],errors=[];
  let documents=0;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{
    if(r.isNavigationRequest()&&r.frame()===page.mainFrame())documents++;
    if(new URL(r.url()).pathname.startsWith('/api/'))requests.set(r,performance.now());
  });
  page.on('requestfailed',r=>requests.delete(r));
  page.on('requestfinished',r=>{
    if(!requests.has(r))return;
    api.push(Math.round(performance.now()-requests.get(r)));
    requests.delete(r);
  });
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);
  await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    return route.fulfill({json:sampleChain(p.get('symbol'),p.get('expiry')||undefined,openAt,1,+p.get('center'))});
  });
  const rail=page.getByRole('navigation',{name:'Main navigation'});
  for(const name of ['Overview','Options Chain','Ask DESK','Journal','Markets','Watchlist','Portfolio Manager','News','Overview']){
    const button=rail.getByRole('button',{name,exact:true});
    const count=api.length,start=performance.now();
    if(!pages.length)await page.goto(runtime.url,{waitUntil:'domcontentloaded'});
    else await button.click();
    await expect(button).toHaveAttribute('aria-current','page');
    await page.locator('main h1:visible').first().waitFor({timeout:5000});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const paintMs=Math.round(performance.now()-start);
    await page.waitForTimeout(400);
    const {metrics}=await cdp.send('Performance.getMetrics');
    const metric=key=>metrics.find(item=>item.name===key).value;
    pages.push({name,paintMs,completedApi:api.length-count,heapMiB:Math.round(metric('JSHeapUsedSize')/1048576),
      elements:await page.locator('*').count(),layoutMs:Math.round(metric('LayoutDuration')*1000)});
  }
  api.sort((a,b)=>a-b);
  console.log(JSON.stringify({environment:'local Chromium with fixtures',pages,documents,
    api:{completed:api.length,p95Ms:api[Math.ceil(.95*api.length)-1],pending:requests.size}}));
  expect(documents).toBe(1);
  expect(api.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
}finally{await browser?.close();await runtime.close();}
