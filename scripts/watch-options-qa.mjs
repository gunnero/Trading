import {expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket,fixtureQuote} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {pairedInterest} from '../src/data/option-walls.mjs';
import {sampleChain,openAt} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(),dir='docs/qa/options';
mkdirSync(dir,{recursive:true});
let browser;
try{
  const api=runtime.url+'/api/options/',listing='NASDAQ:NVDA',expiry='2026-12-18';
  expect((await fetch(api+'flow')).status).toBe(401);
  expect((await testFetch(api+'flow',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'bad'},body:'{}'})).status).toBe(403);
  expect((await (await testFetch(api+'flow')).json()).connected).toBe(false);
  expect((await testFetch(api+'chain?symbol=NVDA&listing=NYSE:NVDA')).status).toBe(400);
  const saved=await (await testFetch(runtime.url+'/api/workspace')).json();
  if(saved.data.watchText.includes(listing))expect((await testFetch(api+'chain?symbol=NVDA&listing=NASDAQ:NVDA')).status).toBe(200);
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'});
  const errors=[],writes=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  page.on('request',r=>{if(r.method()!=='GET'&&r.url().includes('/api/options/'))writes.push(r.url());});
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);
  await mockBriefing(page);
  const stock=sampleChain('NVDA',expiry);
  Object.assign(stock,{listing,dates:[expiry]});
  Object.assign(stock.stock,{iv30:.32,iv30At:openAt});
  for(const c of stock.contracts)Object.assign(c,{listing,volumeAt:openAt});
  Object.assign(stock.contracts.find(c=>c.right==='P'&&c.strike===608),{volume:120013,oi:10830});
  Object.assign(stock.contracts.find(c=>c.right==='C'&&c.strike===612),{volume:63920,oi:1598});
  stock.contracts.find(c=>c.right==='C'&&c.strike===613).oi=50000;
  const snapshot=pairedInterest(stock,'NVDA',openAt);
  await page.route('**/api/workspace',route=>route.fulfill({json:{...saved,data:{...saved.data,
    watchText:'NASDAQ:NVDA,NYSE:IBM,###CRYPTO,BITSTAMP:BTCUSD',
    preferences:{...saved.data.preferences,focus:'custom',customSymbol:listing}}}}));
  await page.route('**/api/market/quotes?*',route=>{
    const keys=new URL(route.request().url()).searchParams.get('symbols').split(',');
    const quotes=Object.fromEntries(keys.map(key=>[key,fixtureQuote(key)]));
    if(quotes[listing])Object.assign(quotes[listing].quote,{price:611.13,previousClose:610,
      live:true,sessionType:'regular',sessionDate:'2026-12-14',observedAt:new Date(openAt).toISOString()});
    return route.fulfill({json:{quotes}});
  });
  await page.route('**/api/options/walls?*',route=>{
    const params=new URL(route.request().url()).searchParams;
    expect(params.get('listing')).toBe(listing);
    return route.fulfill({json:{status:'ready',cache:{[listing]:{stock:stock.stock,windows:{[expiry]:snapshot},dates:[expiry]}}}});
  });
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    return route.fulfill({json:p.get('listing')===listing?stock:sampleChain(p.get('symbol'))});
  });
  await page.goto(runtime.url+'/#overview');
  const outlook=page.locator('.daily-move').filter({hasText:'NVDA'});
  await expect(outlook).toContainText('±2.00%');
  await expect(outlook).toContainText('Call wall $613.00');
  await page.getByRole('button',{name:'Order flow',exact:true}).click();
  await expect(page.locator('.order-flow-symbols button[aria-pressed=true]')).toHaveText('NVDA');
  await page.getByRole('button',{name:'Close order flow'}).click();
  await outlook.locator('summary').click();
  await outlook.getByRole('link',{name:'Check NVDA contracts'}).click();
  const select=page.getByLabel('Watchlist options');
  await expect(select).toHaveValue(listing);
  await expect(select.locator('option')).toHaveCount(3);
  await expect(page.locator('.oc-day')).toContainText('4 DTE · Paper review · '+expiry);
  await expect(page.locator('.oc-day')).not.toContainText('0DTE');
  await expect(page.getByRole('button',{name:'0DTE',exact:true})).toBeDisabled();
  await expect(page.locator('.oc-flow')).toContainText('Trade feed disconnected');
  const comparison=page.getByRole('region',{name:'Calls vs puts'});
  await expect(comparison.getByText('9/9 paired strikes')).toHaveCount(2);
  await expect(comparison).toContainText('Calls 80,007');
  await expect(comparison).toContainText('Puts 136,104');
  const panel=page.locator('.oc-flow');
  const calls=panel.getByRole('group',{name:'Calls'}).getByRole('button');
  const puts=panel.getByRole('group',{name:'Puts'}).getByRole('button');
  await expect(calls).toHaveCount(3);
  await expect(puts).toHaveCount(5);
  await expect(calls.first()).toHaveAccessibleName('Inspect NVDA 612 Call, volume 63,920, open interest 1,598');
  await expect(puts.first()).toHaveAccessibleName('Inspect NVDA 608 Put, volume 120,013, open interest 10,830');
  await page.getByRole('switch',{name:'Dark mode'}).click();
  for(const width of [1440,820,390,320]){
    await page.setViewportSize({width,height:1050});
    expect(await panel.locator('.oc-activity-row').evaluateAll(rows=>rows.every(r=>r.scrollWidth<=r.clientWidth))).toBe(true);
    await comparison.screenshot({path:dir+'/comparison-'+width+'.png'});
    await panel.screenshot({path:dir+'/activity-'+width+'.png'});
  }
  const toggle=panel.getByRole('button',{name:'Volume alerts'});
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await toggle.click();
  const alert=page.locator('.oc-volume-alert');
  await expect(alert).toHaveCount(0);
  Object.assign(stock.contracts.find(c=>c.right==='C'&&c.strike===612),{volume:79000,volumeAt:openAt+500});
  await expect(alert).toContainText('NVDA 612 Call · +15,080 (+23%)');
  await alert.getByRole('button',{name:'Dismiss volume alerts'}).click();
  await expect(alert).toHaveCount(0);
  await toggle.click();
  await panel.getByText('Connect Unusual Whales',{exact:true}).click();
  await expect(panel.getByLabel('Unusual Whales API token')).toBeVisible();
  await calls.first().press('Enter');
  await expect(page.locator('.oc-detail-title h2')).toContainText('NVDA 612 Call');
  await puts.first().click();
  await expect(page.locator('.oc-detail-title h2')).toContainText('NVDA 608 Put');
  await page.setViewportSize({width:1440,height:960});
  await page.getByRole('switch',{name:'Dark mode'}).click();
  const r={key:listing,symbol:'NVDA',strike:612,expiry,right:'C',premium:52000,at:openAt,volume:1200,oi:400,size:200};
  await page.route('**/api/options/flow',route=>route.fulfill({json:{status:'ready',connected:true,at:openAt,
    day:'2026-12-14',rows:[r,{...r,at:openAt-5000}]}}));
  await page.reload();
  await expect(page.locator('.oc-flow')).toContainText('Calls $104,000');
  await expect(page.locator('.oc-flow')).toContainText('×2 prints');
  await page.locator('.oc-toolbar').getByText('SPY',{exact:true}).click();
  await expect(page.locator('.oc-day')).toContainText('0DTE · Paper review');
  await select.selectOption(listing);
  await expect(page.getByText('Explain this setup',{exact:true})).toHaveCount(1);
  await expect(page.locator('.oc-day')).toContainText('4 DTE');
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:960});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await page.locator('.oc-flow').screenshot({path:dir+'/watch-flow-'+width+'.png'});
    await page.locator('.oc-day').screenshot({path:dir+'/watch-screen-'+width+'.png'});
  }
  expect(errors).toEqual([]);
  expect(writes).toEqual([]);
  console.log('PASS custom stock outlook, stock IV, OI, dated review, ETF switching, activity, feed privacy and mobile layout');
}finally{await browser?.close();await runtime.close();}
