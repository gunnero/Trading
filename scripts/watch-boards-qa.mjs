import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1270,height:810}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await mockMarket(page);await mockBriefing(page);
  await page.goto(runtime.url+'/#watchlist');
  const button=name=>page.getByRole('button',{name,exact:true});
  await expect(page.locator('h1')).toHaveText('Watchlist');
  await page.getByLabel('Select NASDAQ:QQQ').check();
  await page.getByLabel('List name').fill('Daily');
  await button('Save selection').click();
  await expect(page.locator('.board-grid article')).toHaveCount(1);
  await button('Add notes').click();
  await page.getByLabel('Research notes').fill('Test');
  await button('Save research').click();
  await expect(button('View notes')).toBeVisible();
  await page.reload();
  await page.getByLabel('Named watchlist').selectOption({label:'Daily'});
  await expect(button('View notes')).toBeVisible();
  await button('Heatmap').click();
  for(const width of [1280,768,390,320]){
    await page.setViewportSize({width,height:820});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  }
  await button('Manage symbols').click();
  await expect(page.getByRole('heading',{name:/^Watchlist ·/})).toBeVisible();
  expect(errors).toEqual([]);
  console.log('PASS named list, notes, reload, heatmap and symbol manager');
}finally{await browser.close();await runtime.close();}
