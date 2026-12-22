import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1240,height:800}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await mockMarket(page);await mockBriefing(page);
  expect((await fetch(runtime.url+'/api/journal/reviews')).status).toBe(401);
  await page.goto(runtime.url+'/#journal/reports');
  const open=page.getByRole('button',{name:'Journal center'});
  await open.click();
  const center=page.getByRole('dialog',{name:'Journal center'});
  await center.locator('summary').filter({hasText:'Skipped setups'}).click();
  await center.locator('textarea').first().fill('Review this setup');
  await center.getByText('Save note',{exact:true}).first().click();
  await expect(center.getByText('Saved',{exact:true})).toBeVisible();
  await center.getByText(/Private attachments/).first().click();
  await center.locator('input[type=file]').first().setInputFiles({name:'qa.png',mimeType:'image/png',buffer:await page.screenshot()});
  await expect(center.getByText(/Before · qa.png/)).toBeVisible();
  await page.reload();await open.click();
  await center.locator('summary').filter({hasText:'Skipped setups'}).click();
  await expect(center.locator('textarea').first()).toHaveValue('Review this setup');
  await center.getByText(/Private attachments/).first().click();
  const download=page.waitForEvent('download');
  await center.getByText(/Before · qa.png/).click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
  page.once('dialog',d=>d.accept());
  await center.getByRole('button',{name:'Remove',exact:true}).first().click();
  await expect(center.getByText(/Before · qa.png/)).toHaveCount(0);
  await center.getByText(/Historical strategy test/).click();
  await expect(center.getByRole('button',{name:'Run test'})).toBeVisible();
  expect(errors).toEqual([]);
  console.log('PASS journal center, private notes, upload, reload, download and deletion');
}finally{await browser.close();await runtime.close();}
