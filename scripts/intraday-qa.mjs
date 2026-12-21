import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors=[],orders=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(req.method()!=='GET'&&!['/api/options/alerts','/api/options/plans'].includes(new URL(req.url()).pathname)&&/options|trading212/.test(req.url()))orders.push(req.url());});
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>route.fulfill({json:sampleChain('QQQ')}));
  const history=['09','10','11','14'].flatMap(day=>Array.from({length:day==='14'?18:78},(_,i)=>{
    const sessionDate='2026-12-'+day,timestamp=Date.parse(sessionDate+'T14:30Z')/1000+i*300;
    return {sessionDate,timestamp,end:timestamp+300,complete:true,ohlc:[610+i,611+i,609+i,612+i],volume:day==='14'?200:100};
  }));
  expect((await fetch(runtime.url+'/api/market/intraday?symbol=QQQ')).status).toBe(401);
  await page.route('**/api/market/intraday?*',route=>route.fulfill({json:{
    symbol:'QQQ',timeframe:'5m',status:'ok',candles:history,fetchedAt:new Date(openAt).toISOString()
  }}));
  await page.goto(runtime.url+'/#options/QQQ');
  const stats=page.locator('.session-stats');
  await expect(stats).toContainText('2.00×');
  await expect(stats).toContainText('3,600 shares vs 1,800 average');
  console.log('PASS same-time relative volume on the active Options listing');
  expect(errors).toEqual([]);
  expect(orders).toEqual([]);
}finally{await browser.close();await runtime.close();}
