import {expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket,fixtureQuote} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {sampleChain} from '../tests/fixtures/chain.mjs';

const dir='docs/qa/session-outlook';
mkdirSync(dir,{recursive:true});
const runtime=await testRuntime();
let browser;
try {
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'});
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',r=>requests.push(r.url()));
  const read=async()=>await (await testFetch(runtime.url+'/api/workspace')).json();
  const before=await read();
  await mockMarket(page);
  await mockBriefing(page);
  const day='2026-12-14',at=Date.parse(day+'T14:34:10Z'),open=Date.parse(day+'T14:30:00Z')/1000;
  const observedAt=new Date(at).toISOString();
  await page.clock.setFixedTime(new Date(at));
  let interval='2m';
  await page.route('**/api/workspace',route=>route.fulfill({json:{...before,data:{...before.data,
    levelText:'LVLS '+day+'\nSPY|30min|S 700-699\nQQQ|30min|S 610-609',
    preferences:{...before.data.preferences,setupInterval:interval}}}}));
  function quote(key){
    const q=fixtureQuote(key);
    if(!q.quote)return q;
    const price={SPY:700.3,QQQ:610.3,VXN:30,VIX:24}[key]??q.quote.price;
    return {...q,fetchedAt:observedAt,quote:{...q.quote,price,previousClose:price-1,changePercent:100/(price-1),
      observedAt,sessionDate:day,sessionType:'regular',session:'Regular session'}};
  }
  await page.route('**/api/market/quotes?*',route=>{
    const keys=new URL(route.request().url()).searchParams.get('symbols').split(',');
    return route.fulfill({json:{quotes:Object.fromEntries(keys.map(key=>[key,quote(key)]))}});
  });
  await page.route('**/api/market/setup?*',route=>{
    const params=new URL(route.request().url()).searchParams;
    const symbol=params.get('symbol'),base=symbol==='SPY'?700:610;
    if(!['QQQ','SPY'].includes(symbol)||params.get('interval')!=='2m')return route.fallback();
    const bars=[0,1].map(i=>({timestamp:open+i*120,end:open+(i+1)*120,closed:true,sessionDate:day,
      open:i?base+.2:base,high:base+.5,low:i&&symbol==='QQQ'?base+.1:base-.1,close:base+.3,
      indicators:{ema9:base,ema21:base-1,vwap:base-.2}}));
    return route.fulfill({json:{...quote(symbol),symbol,from:day,timeframe:'2m',bars,provider:'Yahoo Finance',
      through:open+240,coverage:{expected:2,received:2}}});
  });
  await page.route('**/api/options/chain?*',route=>route.fulfill({json:sampleChain('SPY',day,at)}));
  await page.route('**/api/market/ibkr-order-flow?*',route=>route.fulfill({json:{symbol:'SPY',status:'connected',
    quote:{status:'live',reading:{at,bid:700.29,ask:700.31}},
    tape:{status:'live',trades:[{size:50,price:700.3,at},{size:200,price:690,at:at-30000}]}}}));
  const rows=page.locator('.daily-move'),spy=rows.first(),qqq=rows.last();
  await page.goto(runtime.url+'/#overview');
  await expect(spy).toContainText('Bullish retest confirmed');
  await expect(qqq).toContainText('Waiting for retest');
  await expect(qqq.locator('.move-signal').first()).toContainText('Bullish');
  expect(requests.some(url=>url.includes('/options/chain')||url.includes('ibkr-order-flow'))).toBe(false);
  await spy.locator('summary').press('Enter');
  await expect(spy).toContainText('9/9 paired strikes');
  await expect(spy).toContainText('50 shares');
  await expect(spy).not.toContainText('250 shares');
  expect(requests.some(url=>url.includes('select=1'))).toBe(false);
  await expect(qqq.locator('.move-details')).toHaveCount(0);
  await spy.locator('summary').click();
  for (const width of [1440,1366,1280,1100,1024,950,820,600,390,360,320]){
    await page.setViewportSize({width,height:960});
    await page.mouse.move(0,0);
    const overflow=await rows.evaluateAll(nodes=>nodes.some(n=>n.scrollWidth>n.clientWidth+1)||document.documentElement.scrollWidth>innerWidth+1);
    expect(overflow,'Overflow at '+width).toBe(false);
    if([1440,390].includes(width))await page.locator('.page-market-context').screenshot({path:dir+'/fixture-'+width+'.png'});
  }
  interval='5m';
  await page.reload();
  await expect(spy).toContainText('Bullish retest confirmed');
  await expect(qqq).toContainText('Waiting for retest');
  await page.clock.setFixedTime(new Date(at+120000));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(spy).toContainText('Waiting for latest close');
  await expect(spy).not.toContainText('retest confirmed');
  expect(await read()).toEqual(before);
  expect(errors).toEqual([]);
  console.log('PASS Overview bias, separate retest stages, stale expiry, optional context, saved interval independence and responsive layout');
} finally {
  await browser?.close();
  await runtime.close();
}
