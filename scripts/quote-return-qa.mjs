import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);
  await mockBriefing(page);
  let at=openAt,reads=0,claims=0,hold,missing=false,stale=false;
  await page.route('**/api/options/chain?*',async route=>{
    const p=new URL(route.request().url()).searchParams;
    const chain=sampleChain('QQQ',p.get('expiry')||undefined,at,1,+p.get('center'));
    if(p.has('select'))claims++;
    for(const row of chain.contracts){
      row.bidAt=at-(stale?30000:3000);
      row.askAt=missing?null:at-1000;
      row.tradeTime=missing?null:at-63000;
    }
    reads++;
    if(hold)await hold.promise;
    await route.fulfill({json:chain});
  });
  const hide=()=>page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const resume=()=>page.evaluate(()=>{
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    return new Promise(resolve=>requestAnimationFrame(()=>resolve(document.querySelector('.oc-monitor-title b')?.textContent)));
  });
  const button=page.getByRole('button',{name:'QQQ 612 Call',exact:true});
  await page.goto(runtime.url+'/#options/QQQ');
  await button.click();
  const monitor=page.locator('.oc-monitor-title b'),times=page.locator('.oc-quote-times');
  const buy=page.getByRole('button',{name:'Paper buy',exact:true});
  await expect(monitor).toHaveText('Live');
  await expect(buy).toBeEnabled();
  const initialClaims=claims;
  // Block an in-flight read across a hide and a slower replacement read on
  // return. A response started before the switch must not restore Live.
  const before=reads;
  const old=hold=Promise.withResolvers();
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect.poll(()=>reads).toBeGreaterThan(before);
  await hide();
  const fresh=hold=Promise.withResolvers();
  const prior=reads;
  at+=600000;
  await page.clock.setFixedTime(new Date(at));
  expect(await resume()).toBe('Cached');
  await expect.poll(()=>reads).toBeGreaterThan(prior);
  old.resolve();
  await expect(page.locator('.oc-source')).toContainText('Verifying');
  await expect(monitor).toHaveText('Cached');
  await expect(buy).toBeDisabled();
  await expect(button).toHaveAttribute('aria-pressed','true');
  hold=null;
  fresh.resolve();
  await expect(monitor).toHaveText('Live');
  await expect(buy).toBeEnabled();
  await expect(times).toContainText('Bid received 17:09:57');
  await expect(times).toContainText('Ask received 17:09:59');
  await expect(times).toContainText('Last trade 17:08:57');
  await expect(button).toHaveAccessibleDescription(/Bid received.*17:09:57.*Ask received.*17:09:59/);
  await expect(page.locator('.oc-stats')).toContainText(/Bid received.*17:09:57.*Ask received.*17:09:59/);
  await expect(page.locator('.oc-detail-title')).toContainText('17:08:57');
  for(const [width,height] of [[1440,900],[720,450],[390,820],[320,700]]){
    await page.setViewportSize({width,height});
    await expect(times).toBeVisible();
    await expect.poll(()=>times.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return Math.max(r.right-innerWidth,-r.left,el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight,
        ...[...el.children].map(child=>child.getBoundingClientRect().bottom-r.bottom));
    })).toBeLessThanOrEqual(1);
  }
  // App switching can send only focus when the browser remains visible.
  const pending=hold=Promise.withResolvers();
  at+=30000;
  await page.clock.setFixedTime(new Date(at));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(monitor).toHaveText('Cached');
  hold=null;
  pending.resolve();
  await expect(monitor).toHaveText('Live');
  // A persisted page can return without a visibility event. Keep a filtered
  // window in place while it is rechecked, but don't claim current matches.
  await page.locator('.oc-filters summary').click();
  await page.locator('.oc-filters').getByLabel('Min ask').fill('4');
  await expect(button).toBeVisible();
  await page.getByLabel('Sort this window').selectOption('C-oi');
  const strikes=()=>page.locator('.oc-pair strong').evaluateAll(nodes=>nodes.map(el=>Number(el.firstChild.textContent)));
  const pairs=await strikes();
  expect(pairs[0]).toBeGreaterThan(pairs[1]);
  const restore=hold=Promise.withResolvers();
  await page.evaluate(()=>{
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await expect(monitor).toHaveText('Cached');
  expect(await strikes()).toEqual(pairs);
  await expect(page.locator('.oc-filters summary')).toContainText('0 /');
  await expect(times).toContainText('Cached');
  await expect(buy).toBeDisabled();
  hold=null;
  restore.resolve();
  await expect(monitor).toHaveText('Live');
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  await hide();
  stale=true;
  await resume();
  await expect(monitor).toHaveText('Stale');
  await expect(buy).toBeDisabled();
  await hide();
  missing=true;
  await resume();
  await expect(times).toContainText('Ask received —');
  await expect(times).toContainText('Last trade —');
  expect(claims).toBe(initialClaims);
  expect(errors).toEqual([]);
  console.log('PASS first frame cached, interrupted read, new receipt and trade times, responsive row, focus-only return, stale and missing data');
}finally{await browser?.close();await runtime.close();}
