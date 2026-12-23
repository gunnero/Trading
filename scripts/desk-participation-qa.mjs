import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1400,height:920}});
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===runtime.url?route.continue():route.abort());
  await mockMarket(page);
  await mockBriefing(page);
  await page.clock.setFixedTime(new Date('2026-12-10T16:00:00Z'));
  const samples=[0,1,2].map(i=>({source:'Fixture',exchange:'NYSE',observedAt:'2026-12-10T15:0'+i+':00Z',
    sessionDate:'2026-12-10',authorized:true,mapped:true,delaySeconds:0,tick:i-1,add:i*2,trin:1+i*.02,
    breadth:{total:100,advancing:50+i,declining:50-i,unchanged:0,vwap:{covered:43,above:29}}}));
  await page.route('**/api/market/internals',route=>route.fulfill({json:{status:'unconfigured'}}));
  await page.route('**/api/market/internals/ibkr?*',route=>{
    requests.push(route.request().method());
    return route.fulfill({json:{status:'denied',issues:{add:354,tick:354,trin:354}}});
  });
  await page.goto(runtime.url+'/#overview');
  await page.getByText('Watchlist breadth',{exact:true}).click();
  const panel=page.getByRole('region',{name:'Exchange breadth and internals'});
  await expect(panel).toContainText('No exchange file configured');
  expect(requests).toEqual([]);
  await panel.getByRole('button',{name:'Monitor with IBKR'}).click();
  await expect(panel).toContainText('Missing market data permission (354)');
  await expect(panel).toContainText('Requests stopped');
  await panel.getByRole('button',{name:'Stop monitoring'}).click();
  await panel.getByText('Review a local exchange snapshot').click();
  const load=data=>panel.getByLabel('Exchange snapshot',{exact:true}).setInputFiles({
    name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  await load(samples);
  await expect(panel).toContainText('29/43');
  const chart=panel.getByRole('group',{name:'Imported history'});
  await expect(chart.locator('circle')).toHaveCount(3);
  await chart.getByRole('combobox').selectOption('tick');
  const slider=chart.getByRole('slider');
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext',/· -1$/);
  await page.setViewportSize({width:390,height:820});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await load([samples[0],samples[0]]);
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(chart).toHaveCount(0);
  await page.goto(runtime.url+'/#markets');
  await expect(panel.getByRole('button',{name:'Monitor with IBKR'})).toBeVisible();
  expect(requests).toEqual(['POST']);
  expect(errors).toEqual([]);
  console.log('PASS exchange review, timestamped readings, mobile width, permission denied and Markets handoff');
}finally{
  await browser?.close();
  await runtime.close();
}
