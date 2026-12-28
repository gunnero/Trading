import {expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAuthStore} from '../server/auth.mjs';
import {createOptionPaper} from '../server/options-chain.mjs';
import {chainClock} from '../src/data/option-chain.mjs';
import {sampleChain,openAt} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(), dir='docs/qa/options';
mkdirSync(dir,{recursive:true});
let browser,auth;
try{
  const api=runtime.url+'/api/options/';
  for(const path of ['chain?symbol=SPY','history','paper','walls'])expect((await fetch(api+path)).status).toBe(401);
  expect((await testFetch(api+'paper',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'bad'},body:'{}'})).status).toBe(403);
  expect((await testFetch(api+'chain?symbol=AAPL')).status).toBe(400);
  expect((await (await testFetch(api+'chain?symbol=SPY')).json()).status).toBe('disabled');
  expect((await (await testFetch(api+'walls')).json()).status).toBe('disabled');
  browser=await launchBrowser();
  // Keep mock quote routes in control after reload, including in WebKit.
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1440,height:1040}});
  const errors=[],orders=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(/\/trading\/|trading212.com/.test(req.url()))orders.push(req.url());});
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);
  await mockBriefing(page);
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  await page.goto(runtime.url+'/#options');
  await expect(page.getByText('Mac TWS is not configured on this server.')).toBeVisible();
  let chain,mode=1,reconnecting=false,offlineAt=0,claims=0,spot;
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    if(p.has('select'))claims++;
    // A disconnected TWS bridge returns a successful HTTP response with
    // the server clock but no symbol, listing, expiration or rows.
    if(offlineAt)return route.fulfill({json:{status:'offline',message:'Mac TWS disconnected. Retrying automatically.',
      clock:chainClock(Number.isFinite(offlineAt)?offlineAt:openAt),serverTime:offlineAt}});
    if(reconnecting)return route.fulfill({json:{symbol:chain.symbol,clock:chain.clock,status:'loading',contracts:[]}});
    chain=sampleChain(p.get('symbol'),p.get('expiry')||undefined,openAt,mode,+p.get('center'));
    if(spot)chain.stock.last=spot;
    return route.fulfill({json:chain});
  });
  await page.route('**/api/options/history?*',route=>{
    const p=new URL(route.request().url()).searchParams,frame=p.get('frame');
    const candles=Array.from({length:Math.floor(90/parseInt(frame))},(_,i)=>{
      const price=+(4+Math.sin(i*.33)*.43+i*.012).toFixed(2);
      return {timestamp:openAt/1000-5400+i*parseInt(frame)*60,ohlc:[price,price+(i%3?.05:-.08),price-.12,price+.1],volume:50+i%7*39};
    });
    return route.fulfill({json:{key:p.get('key'),frame,day:'2026-12-14',status:'ok',fetchedAt:new Date(openAt).toISOString(),candles}});
  });
  auth=openAuthStore({directory:runtime.directory});
  const paper=createOptionPaper(auth.db,{resolve:key=>chain.contracts.find(c=>c.key===key)},()=>openAt);
  await page.route('**/api/options/paper',route=>{
    if(route.request().method()==='GET')return route.fallback();
    return route.fulfill({json:paper.change(route.request().postDataJSON())});
  });
  await page.locator('.oc-toolbar').getByText('SPY',{exact:true}).click();
  await expect(page.locator('.oc-pair')).toHaveCount(9);
  await page.getByText('Explain this setup',{exact:true}).click();
  await expect(page.getByRole('region',{name:'SPY setup explanation'})).toBeVisible();
  await page.getByText('Explain this setup',{exact:true}).click();
  await button('1DTE').click();
  await expect(page.getByLabel('Expiration',{exact:true})).toHaveValue('2026-12-15');
  await page.getByLabel('Expiration',{exact:true}).selectOption('2026-12-18');
  await expect(button(/^SPY 702 Put/)).toBeVisible();
  await button('Higher strikes').click();
  await expect(button(/^SPY 710 Call/)).toBeVisible();
  await button('0DTE').click();
  await button('Greeks').click();
  await expect(page.locator('.oc-head')).toContainText('Gamma');
  await button('Spread').click();
  await expect(page.locator('.oc-head')).toContainText('Width %');
  await button('Quotes').click();
  await button(/^SPY 702 Call/).click();
  await expect(page.locator('.oc-canvas canvas')).toBeVisible();
  await page.locator('.oc-history').getByText('5m',{exact:true}).click();
  await expect(page.locator('.oc-canvas')).toHaveAttribute('aria-label',/5m premium/);
  await button('Save pick').click();
  await expect(button('Remove pick')).toBeEnabled();
  const visibility=hidden=>page.evaluate(value=>{
    // Restore the native getter so WebKit sees the real hide on reload.
    if(value)Object.defineProperty(document,'hidden',{configurable:true,value});
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  const original=await page.locator('.oc-detail').elementHandle();
  const canvas=await page.locator('.oc-canvas canvas').first().elementHandle();
  const initialClaims=claims;
  const backgroundReads=[];
  page.on('request',r=>{
    if(/\/api\/options\/(paper|flow|history)/.test(r.url()))backgroundReads.push(r.url());
  });
  const scroll=await page.locator('.oc-detail').evaluate(node=>{node.scrollIntoView();return scrollY;});
  for(let i=0;i<3;i++){
    await visibility(true);
    spot=702.21+i*.01;
    await visibility(false);
    await expect(page.locator('.oc-spot')).toHaveText('$'+spot.toFixed(2));
    expect(await canvas.evaluate(node=>node.isConnected)).toBe(true);
  }
  expect(backgroundReads).toEqual([]);
  spot=null;
  await visibility(true);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await original.evaluate(node=>node.isConnected)).toBe(true);
  offlineAt=openAt;
  await visibility(false);
  await expect(page.locator('.oc-source')).toContainText('Disconnected');
  await expect(page.locator('.oc-pair')).toHaveCount(9);
  await expect(page.locator('.oc-monitor')).toContainText('Cached');
  await expect(button('Paper buy')).toBeDisabled();
  expect(await canvas.evaluate(node=>node.isConnected)).toBe(true);
  expect(await page.evaluate(()=>scrollY)).toBe(scroll);
  await visibility(true);
  offlineAt=0;
  reconnecting=true;
  await visibility(false);
  await expect(page.locator('.oc-source')).toContainText('Reconnecting');
  await expect(page.locator('.oc-pair')).toHaveCount(9);
  await expect(page.locator('.oc-monitor')).toContainText('Cached');
  await expect(page.locator('.oc-readings')).not.toContainText('4.58');
  await expect(button('Paper buy')).toBeDisabled();
  await expect(page.locator('.oc-canvas')).toHaveAttribute('aria-label',/5m premium/);
  await expect(button('Remove pick')).toBeVisible();
  expect(await page.evaluate(()=>scrollY)).toBe(scroll);
  reconnecting=false;
  await expect(button('Paper buy')).toBeEnabled();
  expect(await original.evaluate(node=>node.isConnected)).toBe(true);
  expect(claims).toBe(initialClaims);
  console.log('PASS tab switch and IBKR reconnect retain the chain, selection, premium interval, picks and scroll without reclaiming the feed');
  await button('Greeks').click();
  const returnY=await page.locator('.oc-detail').evaluate(node=>{node.scrollIntoView();return scrollY;});
  expect(returnY).toBeGreaterThan(0);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('trading-desk.position.v1')).y)).toBe(returnY);
  await page.evaluate(()=>history.replaceState(null,'','/'));
  await page.reload();
  await expect(page.locator('.oc-detail')).toContainText('SPY 702 Call');
  await expect(page.locator('.oc-head')).toContainText('Gamma');
  await expect(page.locator('.oc-canvas')).toHaveAttribute('aria-label',/5m premium/);
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(returnY);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  console.log('PASS reopening the root restores the verified contract, mode, chart interval and scroll');
  await button('Paper buy').click();
  await page.getByLabel('Fee per contract',{exact:false}).fill('0.65');
  await button('Confirm paper entry').click();
  await expect(button(/^Close 1 paper/)).toBeEnabled();
  for(const [width,theme] of [[1440,'light'],[820,'dark'],[390,'light'],[320,'dark']]){
    await page.setViewportSize({width,height:960});
    await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await expect.poll(()=>page.locator('.oc-canvas').evaluate(el=>Math.abs(el.clientWidth-el.querySelector('canvas').clientWidth))).toBeLessThan(2);
    await page.screenshot({path:dir+'/'+width+'.png',fullPage:true});
  }
  await button(/^Close 1 paper/).click();
  await button('Confirm paper exit').click();
  await expect(page.locator('.oc-book')).toContainText('Net −$3.65');
  mode=2;
  await page.locator('.oc-toolbar').getByText('QQQ',{exact:true}).click();
  await expect(page.locator('.oc-detail')).toHaveCount(0);
  await button(/^QQQ 611 Put/).click();
  await expect(button('Paper buy')).toBeDisabled();
  await expect(page.locator('.oc-detail')).toContainText('Frozen');
  await page.reload();
  await page.locator('.oc-book').getByRole('button',{name:/SPY 702 Call/}).first().click();
  await expect(page.locator('.oc-detail')).toContainText('SPY 702 Call');
  await expect(button('Remove pick')).toBeEnabled();
  await button('Remove pick').click();
  await expect(page.locator('.oc-book')).toContainText('Saved picks · 0');
  await visibility(true);
  offlineAt=openAt+86400000;
  await visibility(false);
  await expect(page.locator('.oc-source')).toContainText('Disconnected');
  await expect(page.locator('.oc-pair')).toHaveCount(0);
  await expect(page.locator('.oc-detail')).toHaveCount(0);
  await visibility(true);
  offlineAt='invalid';
  await visibility(false);
  await expect(page.locator('.oc-empty')).toContainText('Could not verify the chain timestamp.');
  expect(errors).toEqual([]);expect(orders).toEqual([]);
  console.log('PASS private chain, switching, charts, paper persistence and fills, mobile layouts and no broker orders');
}finally{auth?.close();await browser?.close();await runtime.close();}
