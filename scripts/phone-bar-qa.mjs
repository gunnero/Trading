import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:390,height:820},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const errors=[],overflow=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    return route.fulfill({json:sampleChain(p.get('symbol'),p.get('expiry')||undefined,openAt,1,+p.get('center'))});
  });
  const manifest=await (await fetch(runtime.url+'/desk.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for(const icon of manifest.icons)expect((await fetch(runtime.url+icon.src)).status).toBe(200);
  await page.goto(runtime.url+'/#overview');
  const bar=page.getByRole('navigation',{name:'Quick navigation'});
  await expect(bar.getByRole('button')).toHaveCount(5);
  const chart=page.locator('.chart-panel').first();
  await chart.getByRole('button',{name:'Interact with chart',exact:true}).tap();
  await expect(chart.locator('.touch-chart-shell').first()).toHaveAttribute('data-touch-active','true');
  await chart.getByRole('button',{name:'Done',exact:true}).tap();
  await expect.poll(()=>page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()))).toBe(true);
  for(const name of ['Options','Ask DESK','Journal','Portfolio','Overview']){
    const button=bar.getByRole('button',{name:'Go to '+name});
    await button.tap();await expect(button).toHaveAttribute('aria-current','page');
    if(name==='Options'){
      await expect(page.locator('.oc-table .oc-pair').first()).toBeVisible();
      const header=page.locator('.oc-head>div').first();
      await expect(header.locator('span:visible')).toHaveText(['Bid','Ask']);
    }
  }
  for(const route of ['overview','options','ask','journal','markets','watchlist','portfolio','markets/news','settings/workspace','markets/calendar','settings/account','settings/transfers','settings/connections','settings/watchlist','settings/charts','levels','sentiment','markets/earnings','journal/reports','portfolio/insights']){
    await page.goto(runtime.url+'/#'+route);
    await page.waitForTimeout(350);
    for(const width of [320,390,768,1024]){
      await page.setViewportSize({width,height:width===1024?740:820});
      await page.waitForTimeout(120);
      const extra=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      if(extra>1)overflow.push({route,width,extra});
    }
    console.log('Checked',route,overflow.filter(r=>r.route===route));
  }
  expect(errors).toEqual([]);expect(overflow).toEqual([]);
  console.log('PASS standalone manifest, quick destinations, touch activation and 80 layout checks');
}finally{await browser.close();await runtime.close();}
