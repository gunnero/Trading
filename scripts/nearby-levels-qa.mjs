import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket,fixtureQuote} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
  const errors=[],writes=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/options|trading212|setup-alerts|push/.test(r.url())&&r.method()!=='GET')writes.push(r.url())});
  // Wait for Overview's batched fixture requests before navigation or reload.
  // WebKit reports an in-flight route cancellation as an access control error.
  const pending=new Set();
  let finished=0;
  page.on('request',r=>{if(r.url().includes('/api/market/'))pending.add(r);});
  const done=r=>{if(pending.delete(r))finished=Date.now();};
  page.on('requestfinished',done);
  page.on('requestfailed',done);
  async function overview(reload=false){
    const intraday=page.waitForEvent('requestfinished',r=>r.url().includes('/api/market/intraday?'));
    if(reload)await page.reload();
    else await page.goto(runtime.url+'/#overview');
    await expect(button('Morning prep')).toBeVisible();
    await intraday;
    await expect.poll(()=>pending.size===0&&Date.now()-finished>=600,{timeout:12000}).toBe(true);
  }
  const at=openAt;
  let price=611.25,loss=0,stale=false;
  await page.clock.setFixedTime(new Date(at));
  await mockMarket(page);
  await mockBriefing(page);
  const saved=await (await testFetch(runtime.url+'/api/workspace')).json();
  await page.route('**/api/workspace',r=>r.fulfill({json:{...saved,data:{...saved.data,
    levelText:'LVLS 2026-12-14\nQQQ|30min|D 611-610\nSPY|30min|S 703-702',levelSourceDates:{}}}}));
  await page.route('**/api/options/chain?*',r=>r.fulfill({json:sampleChain('QQQ',undefined,at,1,612)}));
  await page.route('**/api/market/quotes?*',r=>{
    const keys=new URL(r.request().url()).searchParams.get('symbols').split(',');
    const quotes=Object.fromEntries(keys.map(k=>[k,fixtureQuote(k)]));
    for(const key of ['SPY','QQQ'])if(quotes[key]){
      quotes[key].fetchedAt=new Date(at).toISOString();
      Object.assign(quotes[key].quote,{price:key==='SPY'?702.5:price,provider:'IBKR',live:true,sessionType:'regular',
        observedAt:new Date(at-(stale?60000:0)).toISOString(),sessionDate:'2026-12-14'});
    }
    return r.fulfill({json:{quotes}});
  });
  await page.route('**/api/desk/setup-alerts',r=>r.fulfill({json:{enabled:true,alerts:loss?[{
    lostAt:new Date(at).toISOString(),confirmedAt:new Date(at-120000).toISOString(),symbol:'SPY',source:'Fixture',
    timeframe:'2m',sequence:loss,zone:{low:700,high:701,type:'S'},direction:'bullish',id:'loss',
    unread:true,reason:'lost session VWAP',day:'2026-12-14'
  }]:[]}}));
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  const bell=button('Notification center'),badge=bell.locator('.level-badge');
  const nearby=page.locator('dialog .nearby-levels'),rows=nearby.locator('li');
  const close=()=>button('Close dialog').click();
  const open=async()=>{
    await bell.click();
    await nearby.locator('summary').click();
  };
  const chain=runtime.url+'/#options/QQQ';
  await page.goto(chain);
  const call=button(/^QQQ 612 Call/);
  await call.click();
  await button(/Level alerts/).click();
  await expect(badge).toHaveText('2',{timeout:12000});
  await expect(page.locator('.level-notices,.nearby-levels,.setup-loss')).toHaveCount(0);
  await expect(page.locator('.oc-detail-title')).toContainText('QQQ 612 Call');
  await open();
  await expect(rows).toHaveCount(2);
  await expect(nearby).toContainText('0.041% away');
  await expect(nearby).toContainText('Inside zone');
  await expect(nearby).toContainText('Supply');
  await expect(nearby).toContainText('Demand');
  expect(await nearby.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  if(process.env.CAPTURE)await page.screenshot({path:'../nearby.png'});
  await button('Hide QQQ level alerts today').click();
  await expect(rows).toHaveCount(1);
  await close();
  price=610.5;
  await page.reload();
  await expect(badge).toHaveText('1');
  await open();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('SPY');
  await button('Hide all shown today').click();
  await expect(rows).toHaveCount(0);
  await close();
  await overview();
  await page.goto(chain);
  await expect(call).toBeVisible();
  await expect(badge).toHaveCount(0);
  await open();
  await expect(nearby.locator('summary')).toContainText('2 hidden');
  await button('Restore hidden tickers').click();
  await expect(rows).toHaveCount(2,{timeout:12000});
  await close();
  console.log('PASS phone, two simultaneous levels, hide across boundary changes, reload and navigation, restore');
  await page.setViewportSize({width:1440,height:900});
  await call.scrollIntoViewIfNeeded();
  const y=(await call.boundingBox()).y;
  stale=true;
  await expect(badge).toHaveCount(0,{timeout:12000});
  stale=false;
  await expect(badge).toHaveText('2',{timeout:12000});
  expect(Math.abs((await call.boundingBox()).y-y)).toBeLessThanOrEqual(1);
  await expect(page.locator('.level-notices,.nearby-levels,.setup-loss')).toHaveCount(0);
  loss=4;
  await page.reload();
  await expect(badge).toHaveText('3',{timeout:12000});
  await expect(page.locator('.setup-loss')).toHaveCount(0);
  await open();
  await button('Dismiss notice').click();
  await button('Hide all shown today').click();
  await close();
  await page.reload();
  await expect(call).toBeVisible();
  await open();
  await expect(nearby.locator('summary')).toContainText('2 hidden');
  await expect(page.locator('.setup-loss')).toHaveCount(0);
  await expect(page.locator('.desk-inbox')).toContainText('lost session VWAP');
  await close();
  await overview();
  await expect(page.locator('.setup-loss')).toHaveCount(0);
  loss=5;
  await overview(true);
  await expect(page.locator('.setup-loss')).toContainText('lost session VWAP');
  await button('Dismiss notice').click();
  await page.evaluate(()=>localStorage.setItem('trading-desk.hidden-levels.v1',JSON.stringify({day:'2026-12-11',value:['SPY','QQQ']})));
  await overview(true);
  await expect(badge).toHaveText('2',{timeout:12000});
  await expect(page.locator('.setup-loss')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(writes).toEqual([]);
  console.log('PASS stable chain position, stale quote recovery, daily reset, persistent setup dismissal, newer setup retained, no broker or notification writes');
}finally{await browser?.close();await runtime.close();}
