import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket,indicatorFixture} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const browser=await launchBrowser(),runtime=await testRuntime();
const engine=browser.browserType().name(),errors=[],orders=[];
try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(9000);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('crash',()=>errors.push('Page crashed'));
  let navigations=0,reads=0;
  page.on('request',request=>{
    if(request.isNavigationRequest()&&request.frame()===page.mainFrame())navigations++;
    if(request.method()!=='GET'&&/portfolio.*(order|trade)/.test(request.url()))orders.push(request.method());
  });
  await page.clock.setFixedTime(new Date(openAt));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==runtime.url)return route.abort();
    if(/^\/api\/(market\/|options\/(chain|flow|walls)|news|earnings|calendar|company|sentiment)/.test(url.pathname))
      return route.fulfill({status:503,json:{message:'Unavailable in fixture'}});
    return route.continue();
  });
  await mockMarket(page);await mockBriefing(page);
  const candles=indicatorFixture('QQQ','4h');
  await page.route('**/api/market/chart?*',route=>{
    const q=new URL(route.request().url()).searchParams;
    return q.get('symbol')==='QQQ'&&q.get('interval')==='4h'?route.fulfill({json:candles}):route.fallback();
  });
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    reads++;
    return route.fulfill({json:sampleChain(p.get('symbol'),p.get('expiry')||undefined,openAt,1,+p.get('center'))});
  });
  const button=(name,parent=page)=>parent.getByRole('button',{name,exact:typeof name==='string'});
  const widths=[[320,640],[390,844],[820,1100],[1024,740]];
  let dialogs=0;
  async function checkDialog(name){
    const popup=page.getByRole('dialog',{name});
    await expect(popup).toBeVisible();
    await expect.poll(()=>popup.evaluate(d=>d.contains(document.activeElement))).toBe(true);
    // Keep the controls reachable when the user enlarges text and rotates a phone.
    const style=await page.addStyleTag({content:'html{font-size:200%!important}'});
    for(const [width,height] of [...widths,[740,360]]){
      await page.setViewportSize({width,height});
      await expect.poll(()=>popup.evaluate(d=>{
        const b=d.getBoundingClientRect();
        return Math.max(d.scrollWidth-d.clientWidth,-b.left,b.right-innerWidth,b.bottom-innerHeight,-b.top);
      })).toBeLessThanOrEqual(2);
      await expect.poll(()=>popup.evaluate(d=>{
        d.scrollTop=d.scrollHeight;
        const close=d.querySelector('.modal-header .icon-button'),r=close.getBoundingClientRect();
        return r.top>=d.getBoundingClientRect().top-1&&r.bottom<=innerHeight&&
          close.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      })).toBe(true);
    }
    await style.evaluate(node=>node.remove());
    await page.setViewportSize({width:390,height:844});
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    dialogs++;console.log('Checked dialog',name);
  }
  await page.goto(runtime.url+'/#overview');
  // WebKit can report two request events before the initial document commits.
  // Track new navigations during the workflow and independently verify that
  // the same JavaScript document survives the simulated return.
  const initialRequests=navigations;
  const documentId=await page.evaluate(()=>window.deskTestDocument=crypto.randomUUID());
  await button('Skip to main content').press('Enter');
  await expect(page.locator('main h1').first()).toBeFocused();
  const menu=button('Open navigation');
  await menu.focus();await menu.press('Enter');
  const drawer=page.getByRole('dialog',{name:'Navigation'});
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect.poll(()=>drawer.evaluate(d=>d.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  const quote=button(/^Inspect SPY quote/);
  await quote.press('Enter');
  await checkDialog('SPY details');
  await expect(quote).toBeFocused();
  await page.keyboard.press('Control+k');
  const search=page.getByRole('combobox',{name:'Search the desk'});
  await expect(search).toBeFocused();
  await search.fill('QQQ');
  await expect(page.getByRole('listbox',{name:'Desk results'}).getByRole('option').first()).toBeVisible();
  await search.press('ArrowDown');
  await expect(search).toHaveAttribute('aria-activedescendant',/.+/);
  await checkDialog('Search Trading Desk');
  await button('Notification center').tap();
  await page.getByText('Manage monitoring and delivery').click();
  await checkDialog('Notification center');
  await button('Morning prep').tap();
  await checkDialog('Morning prep');
  const panel=page.locator('.chart-panel').first(),chart=panel.locator('.price-chart').first();
  await button('Interact with chart',panel).tap();
  // In a short landscape viewport the plot captures drags. Done must remain
  // reachable without scrolling first, and tapping it must restore page scrolling.
  await page.setViewportSize({width:844,height:320});
  await chart.evaluate(el=>el.scrollIntoView({block:'center'}));
  const done=button('Done',panel);
  await expect.poll(()=>done.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.top>=0&&r.bottom<=innerHeight&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  })).toBe(true);
  await done.tap();
  await expect(chart).toHaveCSS('pointer-events','none');
  await page.setViewportSize({width:390,height:844});
  await button('Interact with chart',panel).tap();
  const reserved=await chart.evaluate(el=>[['+','metaKey'],['=','ctrlKey'],['0','ctrlKey'],['ArrowLeft','altKey']]
    .map(([key,flag])=>el.dispatchEvent(new KeyboardEvent('keydown',{key,[flag]:true,bubbles:true,cancelable:true}))));
  expect(reserved).toEqual([true,true,true,true]);
  await button('Crosshair',panel).tap();
  const read=panel.getByRole('group',{name:'Chart readings'}),status=read.getByRole('status');
  const prev=button('Previous visible reading',read),next=button('Next visible reading',read);
  await next.press('Home');
  await expect(status).toContainText('C ');
  const first=await status.textContent();
  await next.press('ArrowRight');
  await expect(status).not.toHaveText(first);
  await prev.tap();
  await expect(status).toHaveText(first);
  const layer=panel.locator('.touch-inspect-layer');
  await layer.tap({position:{x:119,y:80}});
  await expect(layer.locator('i')).toHaveCount(2);
  await expect(status.locator('.sr-only')).toHaveText(/Open .*high .*low .*close/);
  await next.press('Escape');
  await expect(button('Crosshair',panel)).toBeFocused();
  await expect(layer).toHaveCount(0);
  if(engine==='chromium'){
    // Touch injection here targets an isolated fixture. Other engines run the
    // native Playwright taps, keyboard and screen layout checks above.
    const cdp=await page.context().newCDPSession(page);
    const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    await chart.evaluate(node=>node.scrollIntoView({block:'center'}));
    const box=await chart.boundingBox(),x=Math.round(box.x+box.width*.40),y=Math.round(box.y+90);
    const pinch=distance=>[{x:x-distance,y,id:1},{x:x+distance,y,id:2}];
    await touch('touchStart',pinch(20));
    for(let distance=24;distance<=78;distance+=6)await touch('touchMove',pinch(distance));
    await touch('touchEnd',[]);
    const span=()=>chart.evaluate(el=>+el.dataset.viewEnd-el.dataset.viewStart);
    await expect.poll(span).toBeLessThan(99);
    const start=await chart.getAttribute('data-view-start');
    const pan=offset=>[{x:x+offset,y,id:1}];
    await touch('touchStart',pan(0));
    for(let offset=5;offset<=70;offset+=5)await touch('touchMove',pan(offset));
    await touch('touchEnd',[]);
    await expect.poll(()=>chart.getAttribute('data-view-start')).not.toBe(start);
    await cdp.detach();
  }
  await button('Drawing tools',panel).tap();
  await button('Horizontal level',panel).tap();
  if(engine==='chromium'){
    const cdp=await page.context().newCDPSession(page);
    const overlay=panel.locator('.drawing-overlay');
    await overlay.evaluate(node=>node.scrollIntoView({block:'center'}));
    const box=await overlay.boundingBox(),x=Math.round(box.x+box.width*.4),y=Math.round(box.y+90);
    const pinch=distance=>[{x:x-distance,y,id:1},{x:x+distance,y,id:2}];
    for(const [type,touchPoints] of [['touchStart',pinch(20)],['touchMove',pinch(50)],['touchEnd',[]]]){
      await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    }
    await cdp.detach();
    await expect(panel.locator('.drawing-shape')).toHaveCount(0);
  }
  await panel.locator('.drawing-overlay').tap({position:{x:106,y:96}});
  await expect(panel.locator('.drawing-shape')).toHaveCount(1);
  const clear=button('Clear drawings',panel);
  await clear.press('Enter');
  await expect(button('Cancel',page.getByRole('dialog',{name:'Clear drawings?'}))).toBeFocused();
  await checkDialog('Clear drawings?');
  await expect(clear).toBeFocused();
  await expect(panel.locator('.drawing-shape')).toHaveCount(1);
  await button('Undo drawing',panel).tap();
  await expect(panel.locator('.drawing-shape')).toHaveCount(0);
  await button('Done',panel).tap();
  await button('Go to Options',page.getByRole('navigation',{name:'Quick navigation'})).tap();
  await expect(page.locator('.oc-pair')).toHaveCount(9);
  await button(/^QQQ 612 Call/).first().click();
  await expect(page.locator('.oc-detail-title')).toContainText('QQQ 612 Call');
  const beforeReads=reads;
  await page.evaluate(()=>{
    for(const type of ['pagehide','pageshow']){
      window.dispatchEvent(Object.assign(new Event(type),{persisted:true}));
    }
  });
  await expect.poll(()=>reads).toBeGreaterThan(beforeReads);
  await expect(page.locator('.oc-detail-title')).toContainText('QQQ 612 Call');
  await button(/^Contract alerts/).first().tap();
  await checkDialog('Contract alerts');
  const nav=page.getByRole('navigation',{name:'Quick navigation'});
  for(const target of ['Portfolio','Journal','Ask DESK','Overview']){
    const link=button('Go to '+target,nav);
    await link.tap();
    await expect(link).toHaveAttribute('aria-current','page');
    await page.locator('main h1:visible').first().waitFor();
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  }
  expect(initialRequests).toBeGreaterThan(0);
  expect(navigations-initialRequests).toBe(0);
  expect(await page.evaluate(()=>window.deskTestDocument)).toBe(documentId);
  expect(errors).toEqual([]);expect(orders).toEqual([]);
  console.log(JSON.stringify({engine,dialogs,widths:widths.length+1,restoredSelection:true,initialRequests,additionalNavigations:navigations-initialRequests,gestures:engine==='chromium'?'pinch, pan, tap, drawing, crosshair':'tap, drawing, crosshair'}));
}finally{await browser.close();await runtime.close();}
