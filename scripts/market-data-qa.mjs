if(!process.env.OPENING_BELL_TEST_URL)throw new Error('Use the isolated QA runner.');
import {chromium,expect} from '@playwright/test';
import {existsSync,writeFileSync} from 'node:fs';
import {mockMarket,fixtureQuote} from '../tests/fixtures/market.mjs';
import {createIbkrPreviewState} from '../server/ibkr-market.mjs';
const launch={headless:true};
const executable='/home/gunner/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome',libs='/home/gunner/.cache/mediahub/browser-libs/root/usr/lib/x86_64-linux-gnu';
if(existsSync(executable))launch.executablePath=executable;
if(existsSync(libs))launch.env={...process.env,LD_LIBRARY_PATH:libs};
const browser=await chromium.launch(launch),page=await browser.newPage({viewport:{width:1488,height:1058},reducedMotion:'reduce'});
const errors=[],checks=[];page.on('pageerror',e=>errors.push(e.message));
const mark=s=>{checks.push(s);console.log('PASS '+s);};
try{
 await mockMarket(page);await page.goto(process.env.OPENING_BELL_TEST_URL);
 await expect(page.getByRole('img',{name:/QQQ Yahoo Finance 4h/})).toBeVisible();await expect(page.getByRole('tab',{name:/QQQ/})).toContainText('707.85');
 await expect(page.locator('.market-data-caption')).toContainText('22:00');await page.getByRole('combobox',{name:'Market group',exact:true}).selectOption('futures');await expect(page.locator('.market-ticker')).toContainText('10 min delayed');await page.getByRole('combobox',{name:'Market group',exact:true}).selectOption('indicators');await expect(page.locator('.market-ticker')).toContainText('Daily par yield');
 expect(await page.locator('body').innerText()).not.toMatch(/Sample prices|Sample chart|Sample watchlist|SAMPLE SESSION/);
 await page.getByRole('button',{name:'Source & delays'}).click();await expect(page.getByRole('dialog')).toContainText('pre-market and after-hours chart prices');await expect(page.getByRole('dialog')).toContainText('Options bid/ask and Greeks');await page.keyboard.press('Escape');mark('Actual quote UI, source timestamps, delays and options limitations');
 const previewURL='/api/market/ibkr-preview';
 const anonymous=await browser.newContext();
 try{
   expect((await anonymous.request.get(process.env.OPENING_BELL_TEST_URL+previewURL)).status()).toBe(401);
   expect((await anonymous.request.get(process.env.OPENING_BELL_TEST_URL+'/api/market/watchlist-live')).status()).toBe(401);
 }
 finally{await anonymous.close();}
 expect(await (await page.request.get(process.env.OPENING_BELL_TEST_URL+previewURL)).json()).toMatchObject({status:'disabled',instruments:[]});
 const start=Date.parse('2026-12-01T14:30:00Z');
 const preview=createIbkrPreviewState(()=>start+130_000);
 for(const [symbol,conId,mode] of [['SPY',42,1],['QQQ',43,3]]){
   preview.ingest({event:'listing',symbol,conId});preview.ingest({event:'mode',symbol,mode});
   preview.ingest({event:'trade',symbol,price:602,at:start+129_000});
   preview.ingest({event:'history',symbol,rows:[[start/1000,600,602,599,604,100]]});
   preview.ingest({event:'bar',symbol,row:[start/1000+120,602,603,601,604,100]});
 }
 const previewRoute='**'+previewURL;
 let connected=true;
 await page.route(previewRoute,route=>route.fulfill({json:{status:connected?'connected':'unavailable',instruments:connected?preview.snapshot():[]}}));
 await page.getByRole('button',{name:'Source & delays'}).click();
 const pilot=page.getByRole('region',{name:'IBKR market data preview'});
 await expect(pilot.getByRole('button',{name:/SPY.*602\.00.*Live/})).toBeVisible();
 await expect(pilot.getByRole('img',{name:/SPY 2m IBKR chart/})).toBeVisible();
 await expect(pilot.getByRole('status')).toContainText('Last confirmed close');
 await expect(pilot.getByRole('status')).toContainText('Latest bar unconfirmed');
 await pilot.getByRole('button',{name:/QQQ.*delayed/}).click();
 await expect(pilot.getByRole('img',{name:/QQQ 2m IBKR chart/})).toBeVisible();
 await expect(pilot.getByRole('img',{name:/SPY 2m IBKR chart/})).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});
 await expect(pilot.getByRole('button',{name:/QQQ.*delayed/})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
 connected=false;
 await expect(pilot.getByRole('status')).toContainText('IB Gateway unavailable',{timeout:10_000});
 await expect(pilot.getByRole('img')).toHaveCount(0);
 await page.keyboard.press('Escape');await page.unroute(previewRoute);
 await page.setViewportSize({width:1488,height:1058});
 await expect(page.getByRole('img',{name:/QQQ Yahoo Finance 4h/})).toBeVisible();
 mark('IBKR preview is authenticated, opt-in and clears charts on disconnect');
 const watchRoute='**/api/market/watchlist-live',nvda=page.locator('[data-watchlist-id="NASDAQ:NVDA"]');
 let live=true;
 const liveNvda={status:'ok',quote:{...fixtureQuote('NASDAQ:NVDA').quote,provider:'IBKR',live:true,session:'Regular session',price:212.26}};
 await page.route(watchRoute,route=>route.fulfill({json:{quotes:{'NASDAQ:NVDA':live?liveNvda:{status:'unavailable',message:'IB Gateway unavailable.'}}}}));
 await page.reload();await expect(nvda).toContainText('212.26');await expect(nvda).toContainText('Live · IBKR');
 await expect(page.getByRole('img',{name:/QQQ Yahoo Finance 4h/})).toBeVisible();
 live=false;
 await expect(nvda).toContainText('Yahoo Finance · Fallback',{timeout:10_000});
 await expect(nvda).toContainText('211.95');
 await page.getByRole('button',{name:'View all',exact:true}).click();await expect(page).toHaveURL(/#settings\/watchlist/);
 live=true;
 await expect(nvda).toContainText('Live · IBKR',{timeout:10_000});
 await expect(page.getByText('1 of 52 live now',{exact:true})).toBeVisible();
 await page.unroute(watchRoute);
 await page.goto(process.env.OPENING_BELL_TEST_URL);
 mark('Live-first watchlist quotes show the provider, time and explicit fallback in Overview and Settings');
 // Hold one request while changing symbol again. No old chart may appear under the new heading.
 let release;const held=new Promise(r=>release=r);
 await page.route('**/api/market/chart?symbol=SPY&interval=4h',async route=>{await held;await route.fallback();});
 await page.getByRole('tab',{name:/SPY/}).click();await expect(page.getByRole('heading',{name:'Loading Yahoo chart…'})).toBeVisible();await expect(page.getByRole('img',{name:/QQQ Yahoo/})).toHaveCount(0);
 await page.getByRole('tab',{name:/QQQ/}).click();release();await expect(page.getByRole('img',{name:/QQQ Yahoo Finance 4h/})).toBeVisible();await expect(page.getByRole('img',{name:/SPY Yahoo/})).toHaveCount(0);mark('Pending chart responses cannot leak across symbols');
 await page.route('**/api/market/quotes?*',route=>{const keys=new URL(route.request().url()).searchParams.get('symbols').split(',');return route.fulfill({json:{quotes:Object.fromEntries(keys.map(k=>[k,{...fixtureQuote(k),status:'stale',message:'Cached during test outage.'}]))}});});
 await page.reload();await expect(page.getByRole('tab',{name:/QQQ/})).toContainText('Cached / old quote');await expect(page.getByRole('button',{name:'Review QQQ plan'})).toBeDisabled();await expect(page.locator('.market-data-caption')).toContainText('Cached / old reading');await page.screenshot({path:'docs/qa/market-data-stale.png',fullPage:true});mark('Stale prices remain visibly dated and pause scenario comparisons');
 await page.route('**/api/market/**',route=>route.fulfill({json:route.request().url().includes('/quotes?')?{quotes:Object.fromEntries(new URL(route.request().url()).searchParams.get('symbols').split(',').map(k=>[k,{status:'unavailable',quote:null,message:'Test outage'}]))}:{status:'unavailable',quote:null,message:'History source unavailable.'}}));
 await page.reload();await expect(page.getByRole('heading',{name:'Chart unavailable'})).toBeVisible();await expect(page.getByRole('tab',{name:/QQQ/})).toContainText('—');await expect(page.getByRole('tab',{name:/QQQ/})).not.toContainText('707.85');await expect(page.getByRole('img',{name:/Yahoo Finance/})).toHaveCount(0);await expect(page.getByRole('button',{name:'Review QQQ plan'})).toBeDisabled();await page.screenshot({path:'docs/qa/market-data-unavailable.png',fullPage:true});mark('Provider outage leaves unavailable prices and chart, with no synthetic fallback');
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();expect(errors).toEqual([]);mark('Failure states fit mobile with no uncaught exceptions');
 writeFileSync('docs/qa/market-data-checks.json',JSON.stringify({result:'passed',checks,errors},null,2)+'\n');
}catch(e){await page.screenshot({path:'docs/qa/market-data-failure.png',fullPage:true});throw e;}finally{await browser.close();}
