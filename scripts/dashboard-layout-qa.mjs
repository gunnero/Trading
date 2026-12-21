import {expect} from '@playwright/test';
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
  await page.goto(runtime.url+'/#overview');
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Customize Overview'});
  const chart=page.locator('.workspace-grid .price-chart');
  const order=()=>page.locator('.desk-panels>[data-panel]').evaluateAll(nodes=>nodes.map(n=>n.dataset.panel));
  const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await expect(chart).toBeVisible();
  const original=await order();
  await click('Customize');
  await click('Move Daily move up');
  await dialog.getByLabel('Session briefing',{exact:true}).uncheck();
  await dialog.getByLabel('Chart and order flow size').selectOption('tall');
  await dialog.getByLabel('Watchlist activity size').selectOption('3');
  await dialog.getByLabel('Daily move size').selectOption('half');
  await dialog.getByLabel('Market ticker size').selectOption('half');
  await click('Save layout');
  await page.reload();
  await expect(chart).toBeVisible();
  expect(await order()).toEqual(['move','markets','chart','setup','watch']);
  expect((await chart.boundingBox()).height).toBeGreaterThan(500);
  await expect(page.locator('tr[data-watchlist-id]')).toHaveCount(3);
  for(const width of [1440,1240,1024,768,390,320]){
    await page.setViewportSize({width,height:850});
    await fits();
  }
  await click('Customize');
  expect(await dialog.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.getByLabel('Chart and order flow',{exact:true}).uncheck();
  await click('Save layout');
  await expect(chart).toHaveCount(0);
  await click('Focus mode');
  await expect(chart).toBeVisible();
  await click('Exit focus mode');
  await expect(chart).toHaveCount(0);
  await click('Customize');
  await click('Restore defaults');
  await click('Save layout');
  await expect(chart).toBeVisible();
  expect(await order()).toEqual(original);
  expect(errors).toEqual([]);
  console.log('PASS six Overview panels, order, visibility, widths, chart height, movers count, saved layout, focus and restore from 320 to 1440px');
}finally{await browser.close();await runtime.close();}
