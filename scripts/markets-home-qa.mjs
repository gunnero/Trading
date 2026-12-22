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
  await page.goto(runtime.url+'/#markets');
  await expect(page.locator('h1')).toHaveText('Markets');
  await page.getByLabel('Return window').selectOption('10');
  await page.locator('summary').filter({hasText:'Customize pinned'}).click();
  await page.locator('.markets-home').getByLabel('US2Y').check();
  await page.locator('summary').filter({hasText:'Sector performance'}).click();
  await page.locator('summary').filter({hasText:'Event reactions'}).click();
  for(const width of [1280,768,390,320]){
    await page.setViewportSize({width,height:820});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  }
  await page.getByRole('navigation',{name:'Markets sections'}).getByText('Economic Calendar').click();
  await expect(page.locator('h1')).toHaveText('Economic Calendar');
  expect(errors).toEqual([]);
  console.log('PASS markets layout, heatmap, pinning and calendar navigation');
}finally{await browser.close();await runtime.close();}
