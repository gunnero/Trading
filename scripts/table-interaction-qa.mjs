import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {authenticateTestPage,testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1300,height:750},reducedMotion:'reduce'});
  const errors=[];
  page.setDefaultTimeout(6500);
  page.on('pageerror',e=>errors.push(e.message));
  await authenticateTestPage(page);
  await page.clock.setFixedTime(new Date(openAt));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==runtime.url)return route.abort();
    if(/^\/api\/(market\/|options\/(chain|flow|walls)|news|earnings|calendar|company|sentiment)/.test(url.pathname))
      return route.fulfill({status:503,json:{message:'Unavailable in fixture'}});
    return route.continue();
  });
  await mockMarket(page);
  await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    const params=new URL(route.request().url()).searchParams;
    return route.fulfill({json:sampleChain(params.get('symbol'),params.get('expiry')||undefined)});
  });
  const revision=async()=>(await (await testFetch(runtime.url+'/api/workspace')).json()).revision;
  const initial=await revision();
  await page.goto(runtime.url+'/#settings/watchlist');
  const list=page.getByRole('region',{name:'Grouped watchlist'});
  await expect(list.locator('[data-watchlist-id]').first()).toBeVisible();
  const heading=list.getByRole('columnheader',{name:'Last price'});
  await list.focus();
  // Finish the native paging animation before sorting.
  await list.evaluate(el=>el.addEventListener('scrollend',()=>{el.dataset.settled='yes'},{once:true}));
  await page.keyboard.press('PageDown');
  await expect(list).toHaveAttribute('data-settled','yes');
  await expect.poll(()=>list.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  expect(await list.evaluate(el=>Math.abs(el.querySelector('thead th').getBoundingClientRect().top-el.getBoundingClientRect().top))).toBeLessThan(3);
  await heading.getByRole('button').press('Enter');
  await expect(heading).toHaveAttribute('aria-sort','ascending');
  await expect.poll(()=>list.evaluate(el=>el.scrollTop)).toBe(0);
  await heading.getByRole('button').press('Space');
  await expect(heading).toHaveAttribute('aria-sort','descending');
  await expect(list.locator('.listing-price').first()).toHaveCSS('text-align','right');
  await page.setViewportSize({width:390,height:780});
  await expect(list.locator('thead button').first()).toBeHidden();
  await expect(list).toHaveCSS('max-height','none');
  await page.locator('.listing-filters summary').click();
  await expect(page.getByLabel('Sort watchlist')).toHaveValue('Price high');
  await page.getByLabel('Sort watchlist').selectOption('Default');
  await page.getByLabel('Sort watchlist').press('Escape');
  await expect(page.locator('.listing-filters summary')).toBeFocused();
  expect(await revision()).toBe(initial);
  console.log('PASS grouped header sorting, keyboard scrolling, sticky header and mobile sort without changing the workspace');

  await page.goto(runtime.url+'/#options/QQQ');
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  await button('Compare').click();
  const dialog=page.getByRole('dialog',{name:'Compare contracts'});
  await button('4 contracts',dialog).click();
  const table=dialog.getByRole('table',{name:'Contract metrics'});
  const selected=()=>table.locator('select').evaluateAll(items=>items.map(i=>i.value));
  const before=await selected();
  expect(before).toHaveLength(4);
  const controls=dialog.getByRole('group',{name:'Filter contract metrics'});
  await button('Greeks and IV',controls).press('Enter');
  await expect(table.getByRole('rowheader',{name:'Delta'})).toBeVisible();
  await expect(table.getByRole('rowheader',{name:'Volume'})).toHaveCount(0);
  await button('Liquidity',controls).click();
  await expect(table.getByRole('rowheader',{name:'Delta'})).toHaveCount(0);
  for(const name of ['Volume','Status','Expiration','Bid / ask received']){
    await expect(table.getByRole('rowheader',{name,exact:true})).toBeVisible();
  }
  const region=dialog.getByRole('region',{name:'Contract comparison'});
  await region.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(()=>region.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
  expect(await selected()).toEqual(before);
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
  console.log('PASS filtered comparison preserves all four contracts, source status, timestamp and keyboard access on a phone');
}finally{
  await browser?.close();
  await runtime.close();
}
