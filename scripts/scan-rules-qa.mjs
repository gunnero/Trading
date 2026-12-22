import {expect} from '@playwright/test';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await mockMarket(page);await mockBriefing(page);
  const url=runtime.url+'/api/scan-rules';
  expect((await fetch(url)).status).toBe(401);
  await page.goto(runtime.url+'/#overview');
  await page.locator('.scan-details summary').click();
  const field=page.getByLabel('Closes to confirm, including retest');
  await field.fill('2');
  await page.getByLabel('Require session VWAP').uncheck();
  await page.getByRole('button',{name:'Save scan rules'}).click();
  await expect(page.locator('.scan-editor')).toContainText('Overview scan · v1');
  const [saved]=await (await testFetch(url)).json();
  expect(saved.rules.confirm).toBe(2);expect(saved.rules.vwap).toBe(false);
  const post=(revision,rules)=>testFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules,revision})});
  expect((await post(0,saved.rules)).status).toBe(409);
  expect((await post(1,{...saved.rules,fresh:0})).status).toBe(400);
  await page.close();await runtime.stop();await runtime.start();
  expect(await (await testFetch(url)).json()).toEqual([saved]);
  expect(errors).toEqual([]);
  console.log('PASS Version activation, invalid and concurrent edits, authentication and persistence');
}finally{await browser.close();await runtime.close();}
