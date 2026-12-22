import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/workspace',async route=>{
    const res=await route.fetch(),body=await res.json();
    body.data.plans=[{id:'offline',symbol:'QQQ',thesis:'Sample review evidence',sessionDate:'2026-10-23',priceMode:'sample',strategy:'Long call',expiration:'2026-10-26'}];
    await route.fulfill({json:body});
  });
  await page.goto(runtime.url+'/#settings/workspace');
  await expect(page.locator('.app-shell')).toBeVisible();
  await page.context().setOffline(true);
  const review=page.getByLabel('Offline review');
  await review.getByText('Review saved records').click();
  await review.getByText('Plans',{exact:true}).click();
  await review.locator('summary').click();
  await expect(review).toContainText('Sample review evidence');
  await review.getByRole('searchbox').fill('SPY');
  await expect(review).toContainText('0 saved records');
  await review.getByText('Levels',{exact:true}).click();
  await review.locator('summary').first().click();
  await expect(review).toContainText('QQQ');
  expect(await review.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('Sample review evidence');
  await page.context().setOffline(false);
  await expect(review).toContainText('Back online');
  await review.getByText('Close review').click();
  await expect(review).toHaveCount(0);
  console.log('PASS offline review on phone and return to the original workspace');
}finally{await browser?.close();await runtime.close();}
