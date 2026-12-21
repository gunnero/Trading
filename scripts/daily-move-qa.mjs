import {expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket,fixtureQuote} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {pairedInterest} from '../src/data/option-walls.mjs';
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
  await page.addInitScript(()=>localStorage.setItem('trading-desk.appearance','dark'));
  await mockMarket(page);
  await mockBriefing(page);
  const day='2026-12-14',at=Date.parse(day+'T14:34:10Z'),open=Date.parse(day+'T14:30:00Z')/1000;
  const observedAt=new Date(at).toISOString();
  await page.clock.setFixedTime(new Date(at));
  let interval='2m',live=false;
  await page.route('**/api/workspace',route=>route.fulfill({json:{...before,data:{...before.data,
    levelText:'LVLS '+day+'\nSPY|30min|S 700-699\nQQQ|30min|S 610-609',
    preferences:{...before.data.preferences,setupInterval:interval}}}}));
  function quote(key){
    const q=fixtureQuote(key);
    if(!q.quote)return q;
    const price={SPY:700.3,QQQ:610.3,VXN:30,VIX:24}[key]??q.quote.price;
    return {...q,fetchedAt:observedAt,quote:{...q.quote,price,previousClose:price-1,changePercent:100/(price-1),
      observedAt,live:live&&['SPY','QQQ'].includes(key),sessionDate:day,sessionType:'regular',session:'Regular session'}};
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
  await page.route('**/api/market/chart?*',route=>{
    const params=new URL(route.request().url()).searchParams;
    const symbol=params.get('symbol'),timeframe=params.get('interval');
    if(!['QQQ','SPY'].includes(symbol))return route.fallback();
    const base=symbol==='SPY'?700:610;
    const candles=Array.from({length:64},(_,i)=>{
      const price=base-1+Math.sin(i/5)*2;
      return {timestamp:open-(63-i)*14400,date:day,ohlc:[price,price+.45*Math.cos(i),price-.8,price+.7],volume:5000+i*15};
    });
    return route.fulfill({json:{...quote(symbol),symbol,timeframe,candles}});
  });
  function windows(symbol){
    const dates=[day,'2026-12-15','2026-12-18'];
    const base=symbol==='SPY'?700:610;
    return {dates,windows:Object.fromEntries(dates.map((expiry,i)=>{
      const chain=sampleChain(symbol,expiry,at,1,base);
      chain.contracts.find(c=>c.right==='C'&&c.strike===base+i).oi=50000;
      chain.contracts.find(c=>c.right==='P'&&c.strike===base-2-i).oi=42000;
      const snapshot=pairedInterest(chain,symbol,at);
      for(const wall of snapshot.walls)wall.since=open*1000;
      return [expiry,snapshot];
    }))};
  }
  const cache={SPY:windows('SPY'),QQQ:windows('QQQ')};
  await page.route('**/api/options/walls',route=>route.fulfill({json:{status:'ready',cache}}));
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
  await expect(spy.locator('.wall-details')).toContainText('Supply 699.00–700.00');
  await expect(spy.locator('.wall-item.wall-call')).toContainText('Bullish retest confirmed');
  await expect(spy.locator('.wall-item.wall-call')).toContainText('Inside range');
  await expect(spy.locator('.wall-item.wall-put')).toContainText('42,000 at strike');
  await expect(spy).toContainText('50 shares');
  const chart=page.locator('.workspace-grid .price-chart');
  await expect(chart).toHaveAttribute('data-wall-count','2');
  await expect(page.locator('.scan-details')).toContainText('stocks have levels');
  const visibility=hidden=>page.evaluate(value=>{
    Object.defineProperty(document,'hidden',{configurable:true,value});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  const scanRequests=()=>requests.filter(url=>url.includes('/api/market/setup?')).length;
  const beforeSwitch=scanRequests();
  expect(beforeSwitch).toBeGreaterThan(0);
  await visibility(true);
  await expect(spy).toContainText('No fresh trades');
  await expect(page.locator('.scan-details')).toContainText('stocks have levels');
  await expect(chart).toHaveAttribute('data-wall-count','2');
  await visibility(false);
  await expect(spy).toContainText('50 shares');
  expect(scanRequests()).toBe(beforeSwitch);
  const initial=await page.locator('.wall-bar select').getAttribute('aria-label');
  const base=initial.startsWith('SPY')?700:610;
  await expect(chart).toHaveAttribute('aria-label',new RegExp('Call wall '+base));
  await page.locator('.wall-bar select').selectOption('weekly');
  await expect(chart).toHaveAttribute('aria-label',new RegExp('Call wall '+(base+2)));
  await page.locator('.wall-bar input').uncheck();
  await expect(chart).toHaveAttribute('data-wall-count','0');
  await page.locator('.wall-bar input').check();
  await page.locator('.wall-bar select').selectOption('today');
  await spy.locator('select').selectOption('next');
  await expect(spy.locator('.wall-summary')).toContainText('701.00');
  await expect(qqq.locator('.wall-summary')).toContainText('610.00');
  await spy.locator('select').selectOption('today');
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:960});
    const panel=spy.locator('.wall-details');
    expect(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    if(width!==320)await panel.screenshot({path:dir+'/walls-'+width+'.png'});
  }
  await page.setViewportSize({width:1440,height:960});
  await page.locator('.workspace-grid .chart-panel').screenshot({path:dir+'/walls-chart.png'});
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
  await page.clock.setFixedTime(new Date(at+301000));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(chart).toHaveAttribute('data-wall-count','0');
  await expect(spy.locator('.wall-summary')).toHaveCount(0);
  await page.clock.setFixedTime(new Date(at));
  await page.setViewportSize({width:1366,height:960});
  live=true;
  const writes=[];
  page.on('request',req=>{if(req.method()!=='GET'&&req.url().includes('/api/options/'))writes.push(req.url());});
  await page.route('**/api/options/chain?*',route=>{
    const params=new URL(route.request().url()).searchParams;
    const symbol=params.get('symbol'),base=symbol==='SPY'?700:610;
    const chain=sampleChain(symbol,params.get('expiry')||day,at,1,base);
    chain.stock.last=base+.3;
    return route.fulfill({json:chain});
  });
  await spy.locator('summary').click();
  await spy.getByRole('link',{name:'Check SPY contracts'}).click();
  const screen=page.getByRole('region',{name:'SPY 0DTE paper screen'});
  await expect(screen).toContainText('SPY $700.00 Call');
  await expect(screen).toContainText('Expiration breakeven');
  await screen.screenshot({path:dir+'/day-review.png'});
  await screen.getByRole('button',{name:'Inspect contract'}).click();
  await expect(page.locator('.oc-detail h2')).toContainText('SPY 700 Call');
  await page.setViewportSize({width:320,height:900});
  await expect(screen).toBeVisible();
  expect(await screen.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.clock.setFixedTime(new Date(at+16000));
  await expect(screen).toContainText('Wait');
  await expect(screen.getByRole('button',{name:'Inspect contract'})).toHaveCount(0);
  await page.clock.setFixedTime(new Date(at));
  await page.locator('.oc-toolbar').getByText('QQQ',{exact:true}).click();
  await expect(page.getByRole('region',{name:'QQQ 0DTE paper screen'})).toContainText('Wait');
  expect(writes).toEqual([]);
  expect(await read()).toEqual(before);
  expect(errors).toEqual([]);
  console.log('PASS Overview bias, separate retest stages, stale expiry, optional context, saved interval independence and responsive layout');
} finally {
  await browser?.close();
  await runtime.close();
}
