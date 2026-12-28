import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1280,height:820},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);
  await mockBriefing(page);
  // Register before Desk so that every engine delivers the event to this
  // listener first, even when the window itself is the event target.
  await page.addInitScript(()=>{
    window.addEventListener('hashchange',event=>{
      if(!window.holdRouteChange)return;
      event.stopImmediatePropagation();
      window.holdRouteChange({oldURL:event.oldURL,newURL:event.newURL});
      delete window.holdRouteChange;
    });
  });
  await page.goto(runtime.url+'/#overview');
  const search=page.locator('.desk-rail .desk-search-button');
  const input=page.getByRole('combobox',{name:'Search the desk'});
  const clear=page.getByRole('button',{name:'Clear recent destinations'});
  await search.press('Enter');
  await input.fill('Key levels');
  // Hold just the first hashchange until Search has reopened. This forces
  // the same event ordering as a fast keyboard user, with no timed sleeps.
  await page.evaluate(()=>{
    window.guardCalls=0;
    window.addEventListener('desk:before-navigation',()=>window.guardCalls++);
    window.routeChange=new Promise(resolve=>{window.holdRouteChange=resolve;});
  });
  await input.press('Enter');
  await expect(page).toHaveURL(/#levels$/);
  const change=await page.evaluate(()=>window.routeChange);
  await search.press('Enter');
  await expect(input).toBeFocused();
  await page.evaluate(async({oldURL,newURL})=>{
    window.dispatchEvent(new HashChangeEvent('hashchange',{oldURL,newURL}));
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  },change);
  await expect(clear).toBeVisible();
  await expect(input).toBeFocused();
  expect(await page.evaluate(()=>window.guardCalls)).toBe(1);
  await clear.press('Enter');
  await expect(input).toBeFocused();
  await expect(clear).toHaveCount(0);

  // History traversal still dismisses a dialog and guards each change once.
  await page.goBack();
  await expect(page).toHaveURL(/#overview$/);
  await expect(input).toBeHidden();
  await search.press('Enter');
  await expect(input).toBeFocused();
  await page.goForward();
  await expect(page).toHaveURL(/#levels$/);
  await expect(input).toBeHidden();
  expect(await page.evaluate(()=>window.guardCalls)).toBe(3);

  await page.evaluate(()=>window.addEventListener('desk:before-navigation',e=>e.preventDefault(),{once:true}));
  await page.locator('.desk-rail').getByRole('button',{name:'Watchlist',exact:true}).click();
  await expect(page).toHaveURL(/#levels$/);
  expect(await page.evaluate(()=>window.guardCalls)).toBe(4);
  expect(errors).toEqual([]);
  console.log('PASS immediate Search reopen, recent destinations, keyboard focus, Back, Forward and cancelled navigation');
}finally{await browser?.close();await runtime.close();}
