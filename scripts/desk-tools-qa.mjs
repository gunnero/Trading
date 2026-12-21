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
  page.on('request',req=>{if(req.method()!=='GET'&&/options|trading212/.test(req.url()))orders.push(req.url());});
  let at=openAt,volume=0,offline=false;
  await page.clock.setFixedTime(new Date(at));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    if(offline)return route.fulfill({json:{status:'offline'}});
    const p=new URL(route.request().url()).searchParams;
    const chain=sampleChain(p.get('symbol'),p.get('expiry')||undefined,at,1,+p.get('center'));
    for(const c of chain.contracts){
      c.volumeAt=at;
      if(c.strike===612&&c.right==='C')Object.assign(c,{oi:10,bidSize:1});
      if(c.strike===612&&c.right==='C')c.volume+=volume;
    }
    if(volume)chain.stock.last+=.42;
    return route.fulfill({json:chain});
  });
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  const hide=value=>page.evaluate(hidden=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
    document.dispatchEvent(new Event('visibilitychange'));
  },value);
  await page.goto(runtime.url+'/#options/QQQ');
  await expect(button(/^QQQ 612 Call/)).toBeVisible();
  await hide(true);
  at+=180000;volume=12450;
  await page.clock.setFixedTime(new Date(at));
  await hide(false);
  await expect(page.locator('.oc-away')).toContainText('12,450 contracts');
  await expect(page.locator('.oc-away')).toContainText('QQQ +$0.42');
  await button('Dismiss activity summary').click();
  await expect(page.locator('.oc-away')).toHaveCount(0);
  console.log('PASS comparable return summary after three minutes away');
  await button(/^QQQ 612 Call/).click();
  await expect(page.locator('.oc-liquidity')).toContainText('Low OI');
  await expect(button(/^QQQ 612 Call/)).toHaveAttribute('data-liquidity','Thin size, Low OI');
  await button('Pin contract').click();
  const pins=page.locator('.oc-pins');
  await expect(pins).toContainText('Bid');
  await button('Higher strikes').click();
  await expect(pins).toContainText('Outside window');
  await page.reload();
  await expect(pins).toContainText('QQQ 612 Call');
  await button(/^View pinned QQQ 612 Call/).click();
  await expect(page.locator('.oc-detail-title')).toContainText('QQQ 612 Call');
  await expect(pins).toContainText('Ask');
  await button(/^Unpin QQQ 612 Call/).click();
  await expect(pins).toHaveCount(0);
  console.log('PASS pins survive navigation and reload without carrying old quotes');
  await page.locator('.oc-pace summary').click();
  await expect(page.locator('.oc-pace')).toContainText('one minute');
  await page.locator('.oc-pace').getByRole('button',{name:/5m/}).click();
  await expect(page.locator('.oc-pace [aria-pressed=true]')).toContainText('5m');
  await page.locator('.oc-pace summary').click();
  const sound=button('IBKR disconnect sound');
  await expect(sound).toHaveAttribute('aria-pressed','false');
  await page.evaluate(()=>{
    window.chimes=0;
    const start=OscillatorNode.prototype.start;
    OscillatorNode.prototype.start=function(...args){window.chimes++;return start.apply(this,args);};
  });
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed','true');
  offline=true;
  const warning=page.locator('.feed-warning');
  await expect(warning).toContainText('Disconnected',{timeout:11000});
  await expect.poll(()=>page.evaluate(()=>window.chimes)).toBe(1);
  offline=false;
  await expect(warning).toHaveCount(0,{timeout:8500});
  await sound.click();
  console.log('PASS live-to-offline IBKR warning, optional sound and automatic recovery');
  expect(errors).toEqual([]);
  expect(orders).toEqual([]);
}finally{await browser.close();await runtime.close();}
