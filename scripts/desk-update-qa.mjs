import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage();
  await mockMarket(page);await mockBriefing(page);
  let build,documents=0;
  page.on('request',r=>{if(r.isNavigationRequest())documents++;});
  await page.route('**/api/service/health',async route=>{
    const response=await route.fetch();
    const headers=response.headers();
    if(build)headers['x-desk-build']=build;
    await route.fulfill({response,headers});
  });
  const first=page.waitForResponse(r=>r.url().endsWith('/api/service/health'));
  await page.goto(runtime.url+'/#settings/workspace');
  expect((await first).headers()['x-desk-build']).toEqual(await page.locator('script[type="module"]').first().getAttribute('src'));
  const prompt=page.locator('.desk-update');
  await expect(prompt).toHaveCount(0);
  const button=page.getByRole('button',{name:'Refresh status',exact:true});
  build='/assets/index-new.js';
  await button.click();
  await expect(prompt).toBeVisible();
  await prompt.getByText('Later').click();
  await expect(prompt).toHaveCount(0);
  build='/assets/index-another.js';
  await button.click();
  await expect(prompt).toBeVisible();
  expect(documents).toBe(1);
  console.log('PASS newer build notification without reload');
}finally{await browser?.close();await runtime.close();}
