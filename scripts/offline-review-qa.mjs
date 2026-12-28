import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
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
  await page.getByText('Save for offline review',{exact:true}).click();
  const key='My fixture passphrase 2026';
  await page.getByLabel('Offline passphrase').fill(key);
  await page.getByLabel('Repeat passphrase').fill(key);
  const downloading=page.waitForEvent('download',{timeout:10000});
  await page.getByRole('button',{name:'Save offline copy'}).click();
  const file=runtime.directory+'/review.html';
  await (await downloading).saveAs(file);
  const html=await readFile(file,'utf8');
  expect(html).not.toContain('Sample review evidence');
  expect(html).not.toContain(key);
  const copy=await browser.newPage({viewport:{width:320,height:800},offline:true});
  const outbound=[];
  copy.on('request',r=>{if(!r.url().startsWith('file:'))outbound.push(r.url());});
  await copy.goto(pathToFileURL(file).href);
  await copy.getByLabel('Offline passphrase').fill('Incorrect passphrase');
  await copy.getByText('Unlock copy').click();
  await expect(copy.getByRole('status')).toContainText('Unable to unlock');
  await copy.getByLabel('Offline passphrase').fill(key);
  await copy.getByText('Unlock copy').click();
  await copy.getByRole('combobox').selectOption('Plans');
  await copy.locator('summary').click();
  await expect(copy.locator('body')).toContainText('Sample review evidence');
  await copy.getByRole('button',{name:'Lock',exact:true}).click();
  await expect(copy.locator('body')).not.toContainText('Sample review evidence');
  expect(outbound).toEqual([]);
  await copy.close();
  console.log('PASS private download, offline opening in a new context, bad password, relock and no network');
  // A loopback-only test host remains offline even after Playwright
  // removes its network override. Exercise the browser event in that case.
  const isolated=await page.evaluate(()=>!navigator.onLine);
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
  if(isolated)await page.evaluate(()=>{
    Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
    window.dispatchEvent(new Event('online'));
  });
  await expect(review).toContainText('Back online');
  await review.getByText('Close review').click();
  await expect(review).toHaveCount(0);
  console.log('PASS offline review on phone and return to the original workspace');
}finally{await browser?.close();await runtime.close();}
