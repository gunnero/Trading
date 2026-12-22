import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const scripts=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{
    if(request.resourceType()==='script')scripts.push(new URL(request.url()).pathname);
  });
  await mockMarket(page);await mockBriefing(page);
  await page.goto(runtime.url+'/#overview');
  const rail=page.locator('.desk-rail');
  const button=rail.getByRole('button',{name:'Watchlist',exact:true});
  await expect(button).toBeVisible();
  const count=()=>scripts.filter(path=>/\/(SettingsPage|SettingsWatchlist)-.*\.js$/.test(path)).length;
  expect(count()).toBe(0);
  await button.hover();
  await expect.poll(count).toBe(2);
  await expect(rail.getByRole('button',{name:'Overview',exact:true})).toHaveAttribute('aria-current','page');
  await button.click();
  await expect(page.getByLabel('Search watchlist')).toBeVisible();
  expect(count()).toBe(2);
  expect(errors).toEqual([]);
  console.log('PASS deferred settings, hover preload and reuse');
}finally{await browser?.close();await runtime.close();}
