import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime();
let browser;
try{
  expect((await fetch(runtime.url+'/api/service/health')).status).toBe(401);
  browser=await launchBrowser();
  const page=await browser.newPage();
  await mockMarket(page);
  await mockBriefing(page);
  await page.goto(runtime.url+'/#settings/workspace');
  const region=page.getByRole('region',{name:'Service health'});
  await expect(region).toContainText('GiB');
  const next=page.waitForResponse(r=>r.url().endsWith('/api/service/health'));
  await region.getByRole('button',{name:'Refresh status'}).click();
  const response=await next;
  expect(response.headers()['cache-control']).toBe('no-store');
  expect((await response.json()).completed).toBeGreaterThan(0);
  console.log('PASS private health metrics and refresh');
}finally{await browser?.close();await runtime.close();}
