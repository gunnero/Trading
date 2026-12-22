import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket,indicatorFixture} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await mockMarket(page);await mockBriefing(page);
  const context=page.context(),writes=[],errors=[];
  context.on('request',request=>{
    if(request.url().endsWith('/api/workspace')&&request.method()!=='GET')writes.push(request.method());
  });
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  await context.route('**/api/market/chart?*',route=>{
    const query=new URL(route.request().url()).searchParams;
    return route.fulfill({json:indicatorFixture(query.get('symbol'),query.get('interval'))});
  });
  await page.goto(runtime.url+'/#overview');
  const main=page.getByRole('region',{name:'QQQ chart',exact:true});
  const popup=context.waitForEvent('page');
  await main.getByRole('button',{name:'Open independent chart'}).click();
  const child=await popup;
  await expect(child.locator('.detached-chart .price-chart canvas').first()).toBeVisible();
  await child.getByRole('button',{name:'15m',exact:true}).click();
  await expect(child).toHaveTitle(/QQQ · 15m/);
  await child.getByRole('button',{name:'Indicators',exact:true}).click();
  await expect(main.getByRole('button',{name:'4h',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(main.getByRole('button',{name:'Indicators',exact:true})).toHaveAttribute('aria-pressed','false');
  expect(await child.evaluate(()=>window.opener===null)).toBe(true);
  expect(writes).toEqual([]);expect(errors).toEqual([]);
  console.log('PASS Detached chart with independent timeframe and indicator controls, no preference writes');
}finally{await browser.close();await runtime.close();}
