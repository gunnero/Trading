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
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);
  await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    return route.fulfill({json:sampleChain('QQQ',p.get('expiry')||undefined,openAt,1,+p.get('center'))});
  });
  await page.goto(runtime.url+'/#options/QQQ');
  await page.getByRole('button',{name:/^QQQ 612 Call/}).click();
  const actions=page.locator('.oc-detail-title .oc-actions');
  const jump=page.getByRole('button',{name:'Jump to contract details'});
  await expect(actions).toBeVisible();
  // CSS viewport equivalents of laptop displays at 200% page zoom.
  for(const [width,height] of [[720,450],[640,360],[840,525],[950,600],[1440,900],[360,820]]){
    await page.setViewportSize({width,height});
    await jump.click();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const geometry=await actions.evaluate(row=>{
      const monitor=document.querySelector('.oc-monitor');
      const title=row.closest('.oc-detail-title');
      const bounds=el=>el.getBoundingClientRect();
      const top=bounds(title).top,bottom=bounds(monitor).bottom;
      // Scroll the action buttons close to the top of the viewport.
      window.scrollBy(0,bounds(row).top-24);
      const first=row.querySelector('button');
      const rect=bounds(first);
      const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
      return {top,bottom,firstVisible:first.contains(hit),sticky:getComputedStyle(monitor).position==='sticky'};
    });
    expect(geometry.top).toBeGreaterThanOrEqual(Math.max(0,geometry.bottom));
    expect(geometry.sticky).toBe(height>600);
    if(height<=600)expect(geometry.firstVisible).toBe(true);
  }
  expect(errors).toEqual([]);
  console.log('PASS contract detail jump, unobstructed short-window actions and sticky desktop and portrait monitors');
}finally{await browser?.close();await runtime.close();}
