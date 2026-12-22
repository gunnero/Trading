import {openWatchlist} from '../tests/fixtures/navigation.mjs';
import {testFetch as fetch} from '../tests/fixtures/auth.mjs';
if(!process.env.OPENING_BELL_TEST_URL)throw new Error('Use the isolated QA runner.');
import {chromium,expect} from '@playwright/test';
import {existsSync,writeFileSync} from 'node:fs';
import {mockMarket,fixtureQuote} from '../tests/fixtures/market.mjs';
import {readWatchlist} from '../src/data/watchlist.mjs';
import {starterSector} from '../src/data/watchlist-sectors.mjs';
import {SECTOR_ETF_KEYS} from '../src/data/sector-etfs.mjs';
const launch={headless:true},exe='/home/gunner/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome',libs='/home/gunner/.cache/mediahub/browser-libs/root/usr/lib/x86_64-linux-gnu';
if(existsSync(exe))launch.executablePath=exe;if(existsSync(libs))launch.env={...process.env,LD_LIBRARY_PATH:libs};
const browser=await chromium.launch(launch),page=await browser.newPage({viewport:{width:1488,height:1100},reducedMotion:'reduce'}),base=process.env.OPENING_BELL_TEST_URL,errors=[],checks=[];
page.on('pageerror',e=>errors.push(e.message));const mark=s=>{checks.push(s);console.log('PASS '+s);};
const read=async()=>await(await fetch(base+'/api/workspace')).json(),before=await read();
const save=()=>expect(page.locator('.workspace-save-status')).toContainText('Workspace saved');
const row=id=>page.locator(`[data-watchlist-id="${id}"]`);
async function navigate(){await openWatchlist(page);}
async function add(symbol,exchange='NASDAQ',group='STOCKS'){
  await page.getByRole('button',{name:'Add symbol',exact:true}).click();const d=page.getByRole('dialog');
  await d.getByRole('textbox',{name:'Ticker symbol'}).fill(symbol);await d.getByRole('combobox',{name:'Asset type'}).selectOption(group);await d.getByRole('combobox',{name:'Exchange',exact:true}).selectOption(exchange);await d.getByRole('button',{name:'Add to watchlist',exact:true}).click();
}
try{
  await mockMarket(page);await page.route('**/api/briefing/**',route=>route.fulfill({status:503,json:{status:'unavailable',message:'Isolated test'}}));await page.goto(base+'/#watchlist');
  await expect(page.locator('h1')).toHaveText('Watchlist');
  await page.getByRole('button',{name:'Manage symbols'}).click();
  await expect(page.getByRole('heading',{name:/^Watchlist · \d+ symbols?$/})).toBeVisible();await expect(page).toHaveURL(base+'/#settings/watchlist');
  const settingsNav=page.getByRole('navigation',{name:'Settings sections'});
  await expect(page.locator('.sidebar-settings')).toHaveAttribute('aria-current','page');await expect(settingsNav.getByRole('link',{name:'Watchlist',exact:true})).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Watchlist',exact:true})).toHaveAttribute('aria-current','page');await expect(page.getByRole('navigation',{name:'Quick navigation'}).getByRole('button',{name:'Watchlist',exact:true})).toHaveCount(0);
  await page.reload();await expect(page).toHaveURL(base+'/#settings/watchlist');await expect(row('NASDAQ:NVDA')).toContainText(fixtureQuote('NASDAQ:NVDA').quote.price.toFixed(2));
  await settingsNav.getByRole('link',{name:'Charts',exact:true}).click();await expect(page.getByRole('heading',{name:'Chart defaults',exact:true})).toBeVisible();await page.goBack();await expect(settingsNav.getByRole('link',{name:'Watchlist',exact:true})).toHaveAttribute('aria-current','page');await page.goForward();await expect(page.getByRole('heading',{name:'Chart defaults',exact:true})).toBeVisible();
  await page.clock.install();const marketRequests=[];page.on('request',request=>{if(request.url().includes('/api/market/'))marketRequests.push(request.url());});await page.clock.runFor(61000);expect(marketRequests).toEqual([]);await navigate();await expect.poll(()=>marketRequests.length).toBeGreaterThan(0);await page.clock.resume();
  mark('Watchlist opens independently, symbol management stays in Settings, refresh and browser history retain it, and quote polling stops on other settings');
  await expect(page.locator('.sidebar-footer')).toHaveCount(0);await expect(page.getByRole('button',{name:'Add symbol',exact:true})).toBeVisible();expect((await read()).revision).toBe(before.revision);mark('Watchlist has add/import controls and the sidebar imported-count footer is removed');
  const funds=page.getByRole('button',{name:'Funds',exact:true});
  await funds.click();await expect(funds).toHaveAttribute('aria-pressed','true');
  const fundGroup=page.getByRole('button',{name:/^Funds \(\d+\)$/});
  await expect(row('NASDAQ:QQQ')).toBeVisible();await expect(row('NASDAQ:NVDA')).toHaveCount(0);
  await fundGroup.click();await expect(row('NASDAQ:QQQ')).toHaveCount(0);await fundGroup.press('Enter');await expect(row('NASDAQ:QQQ')).toBeVisible();
  await page.getByRole('button',{name:'All',exact:true}).click();
  await page.getByLabel('Search watchlist').fill('Test fixture NASDAQ:NVDA');await expect(page.locator('[data-watchlist-id]')).toHaveCount(1);
  await page.getByLabel('Search watchlist').fill('');expect((await read()).revision).toBe(before.revision);
  mark('Asset filters, keyboard group disclosure and issuer-name search preserve the saved watchlist');
  const sectorTime=Date.parse('2026-12-01T17:10:00Z'),seed=readWatchlist(before.data.watchText);
  const quoteRoute='**/api/market/quotes?*';
  const sectorQuotes=route=>{
    const {searchParams}=new URL(route.request().url());
    const readings=searchParams.get('symbols').split(',').map(key=>{
      const source=fixtureQuote(key),entry=seed.find(entry=>entry.id===key),sector=starterSector(entry);
      if(!source.quote)return [key,source];
      const changePercent=sector==='Technology'?-1.25:sector==='Financials'?1.75:key==='SPY'?-0.3:key==='NYSEARCA:XLE'?1.8:key==='NYSEARCA:XLK'?-0.5:0;
      const status=['NASDAQ:NVDA','NYSEARCA:XLRE'].includes(key)?'stale':'ok';
      return [key,{...source,status,fetchedAt:new Date(sectorTime).toISOString(),quote:{...source.quote,changePercent,sessionDate:key==='NYSEARCA:XLU'?'2026-11-30':'2026-12-01',observedAt:'2026-12-01T17:09:00Z'}}];
    });
    return route.fulfill({json:{quotes:Object.fromEntries(readings)}});
  };
  await page.clock.setFixedTime(sectorTime);await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));await page.route(quoteRoute,sectorQuotes);
  await page.goto(base+'/#overview');
  const activity=page.locator('.watchlist-panel.compact'),tabs=activity.getByRole('group',{name:'Watchlist view'});
  await expect(tabs.getByRole('button',{name:'Movers'})).toHaveAttribute('aria-pressed','true');
  const sectorPoll=page.waitForRequest(request=>new URL(request.url()).searchParams.get('view')==='sectors');
  await tabs.getByRole('button',{name:'Sectors'}).press('Enter');await sectorPoll;
  const sectors=activity.getByRole('region',{name:'Sector rotation'});
  await expect(sectors).toContainText('37 of 38 stocks compared');
  await expect(sectors.locator('.sector-row').first()).toContainText('Financials');
  await expect(sectors.locator('.sector-rotation-note')).toContainText('Technology averages -1.25% with 22 of 22 falling.');
  await expect(sectors.locator('.sector-rotation-note')).toContainText('Financials averages +1.75% with 5 of 5 rising.');
  await expect(sectors.locator('.sector-benchmark')).toContainText('SPY -0.30%');
  await expect(sectors).toContainText('Dec 1, 2026 · U.S. regular session');
  const technology=sectors.locator('.sector-row').filter({has:page.locator('.sector-name strong', {hasText:/^Technology$/})});
  await technology.locator('summary').press('Enter');
  await expect(technology.getByRole('button',{name:'Open NASDAQ:NVDA details'})).toContainText('Comparable quote unavailable');
  const amd=technology.getByRole('button',{name:'Open NASDAQ:AMD details'});
  await amd.press('Enter');await expect(page.getByRole('dialog')).toHaveAccessibleName('AMD details');
  await page.getByRole('button',{name:'Close dialog'}).click();await expect(amd).toBeFocused();
  await technology.locator('summary').press('Enter');
  for(const [label,symbol] of [['Funds / ETFs','NASDAQ:QQQ'],['Futures','CME_MINI:ES1!'],['Crypto','BITSTAMP:BTCUSD']]){
    const group=sectors.locator('.sector-other details').filter({hasText:label});await group.locator('summary').click();
    await expect(group.getByRole('button',{name:`Open ${symbol} details`})).toBeVisible();await group.locator('summary').click();
  }
  async function toggleTheme(){
    await page.locator('.desk-rail').getByRole('button',{name:'More',exact:true}).click();
    await page.getByRole('switch',{name:'Dark mode'}).click();
    await page.getByRole('button',{name:'Close navigation menu',exact:true}).click();
  }
  await toggleTheme();await activity.screenshot({path:'docs/qa/watchlist-sectors-desktop.png'});await toggleTheme();
  for(const width of [320,390,820,1024]){
    await page.setViewportSize({width,height:844});
    expect(await activity.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    if(width===390)await activity.screenshot({path:'docs/qa/watchlist-sectors-mobile.png'});
  }
  await page.setViewportSize({width:1488,height:1100});
  const basis=sectors.getByRole('group',{name:'Sector comparison'}),marketButton=basis.getByRole('button',{name:'Sector ETFs'});
  const etfRequests=()=>marketRequests.filter(url=>url.includes('/api/market/quotes?')&&new URL(url).searchParams.get('symbols').split(',').some(key=>SECTOR_ETF_KEYS.has(key)));
  expect(etfRequests()).toHaveLength(0);
  await marketButton.press('Enter');await expect(marketButton).toHaveAttribute('aria-pressed','true');
  const etfs=sectors.getByRole('table',{name:'S&P 500 sector ETFs'}),etfRows=etfs.locator('tbody tr');
  await expect(etfRows).toHaveCount(11);await expect(sectors).toContainText('9 of 11 sector ETFs compared');
  await expect(etfRows.first()).toContainText('Energy');await expect(etfRows.first()).toContainText('+1.80%');await expect(etfRows.first()).toContainText('+2.10 pp');
  await expect(etfRows.filter({hasText:'Technology'})).toContainText('-0.20 pp');
  await expect(etfRows.filter({hasText:'Real Estate'})).toContainText('Cached / old quote');
  await expect(etfRows.filter({hasText:'Utilities'})).toContainText('Comparable quote unavailable');
  const energy=etfs.getByRole('button',{name:'Open XLE details'});
  await energy.press('Enter');await expect(page.getByRole('dialog')).toHaveAccessibleName('XLE details');
  await expect(page.getByRole('dialog').getByRole('button',{name:'Use as Custom'})).toHaveCount(0);
  await page.getByRole('button',{name:'Close dialog'}).click();await expect(energy).toBeFocused();
  await toggleTheme();await activity.screenshot({path:'docs/qa/watchlist-sector-etfs-desktop.png'});await toggleTheme();
  for(const width of [320,390,820,1024]){
    await page.setViewportSize({width,height:844});
    expect(await activity.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    if(width===390)await activity.screenshot({path:'docs/qa/watchlist-sector-etfs-mobile.png'});
  }
  await page.setViewportSize({width:1488,height:1100});
  await basis.getByRole('button',{name:'Watchlist stocks'}).click();await expect(sectors).toContainText('37 of 38 stocks compared');
  const previousEtfRequests=etfRequests().length;await page.clock.runFor(11000);expect(etfRequests()).toHaveLength(previousEtfRequests);
  mark('Sector ETFs cover all 11 sectors, rank comparable moves versus SPY, drill into the fund and poll only while selected');
  await tabs.getByRole('button',{name:'Movers'}).click();await expect(activity.getByRole('textbox',{name:'Search watchlist'})).toBeVisible();
  expect(await read()).toEqual(before);await page.unroute(quoteRoute,sectorQuotes);await page.clock.setFixedTime(Date.now());await navigate();
  mark('Sector rotation ranks comparable quotes with breadth and benchmark, opens listing details, and fits desktop and phone without workspace edits');
  await page.locator('.listing-filters summary').click();
  await page.getByLabel('Filter status').selectOption('No levels');
  await page.getByLabel('Filter movement').selectOption('Losers');
  await expect(page.getByRole('heading',{name:'No symbols match'})).toBeVisible();
  await page.getByRole('button',{name:'Reset filters'}).click();
  await page.getByRole('button',{name:'Stocks',exact:true}).click();
  await expect(page.locator('[data-watchlist-id]').first()).toHaveAttribute('data-watchlist-id','NASDAQ:NVDA');
  await page.getByRole('button',{name:'All',exact:true}).click();
  async function importListings(text,duplicate){
    await page.getByRole('button',{name:'Import watchlist',exact:true}).click();
    const dialog=page.getByRole('dialog');
    await dialog.getByLabel('Watchlist export').fill(text);
    const confirm=dialog.getByRole('button',{name:'Import watchlist',exact:true});
    if(duplicate){
      await expect(dialog.locator('.duplicate-row')).toContainText('QQQ');
      await expect(dialog.getByRole('status')).toContainText('NASDAQ:QQQ');
      await expect(confirm).toBeDisabled();
      await dialog.getByRole('button',{name:'Keep first occurrence of each listing'}).click();
      await expect(dialog.locator('.duplicate-row')).toHaveCount(0);
    }
    await confirm.click();
    await save();
  }
  await importListings('###FUND,NASDAQ:QQQ,NASDAQ:QQQ,AMEX:SPY',true);
  await expect(page.locator('[data-watchlist-id]')).toHaveCount(2);
  await importListings(before.data.watchText);await expect(page.locator('[data-watchlist-id]')).toHaveCount(readWatchlist(before.data.watchText).length);
  mark('Direction and status controls work alongside grouped sorting, and importing preserves exact listings and removes duplicates');
  await add('ko','NYSE');await expect(page.getByRole('dialog')).toHaveCount(0);await expect(row('NYSE:KO')).toContainText('100.00');await save();
  await page.reload();await navigate();await expect(row('NYSE:KO')).toBeVisible();expect(readWatchlist((await read()).data.watchText).at(-1)).toMatchObject({id:'NYSE:KO',group:'STOCKS',symbol:'KO'});mark('Adding a symbol loads its quote and persists the exact listing after reload');
  const newListingRoute='**/api/company?symbol=NYSE%3AKO';
  await page.route(newListingRoute,route=>route.fulfill({json:{status:'ok',data:{symbol:'KO',exchange:'NYQ',type:'EQUITY',profile:{sector:'Consumer Defensive'}}}}));
  await page.goto(base+'/#overview');await tabs.getByRole('button',{name:'Sectors'}).click();
  const staples=sectors.locator('.sector-row').filter({hasText:'Consumer Staples'});
  await expect(staples).toContainText(/of 2 compared/);await staples.locator('summary').click();
  await expect(staples.getByRole('button',{name:'Open NYSE:KO details'})).toBeVisible();
  await page.unroute(newListingRoute);await tabs.getByRole('button',{name:'Movers'}).click();await navigate();
  mark('New watchlist stocks join a sector when Yahoo verifies the exact company listing');
  const revision=(await read()).revision;await add('KO','NYSE');await expect(page.getByRole('alert')).toContainText('already in your watchlist');expect((await read()).revision).toBe(revision);
  await page.getByRole('textbox',{name:'Ticker symbol'}).fill('BAD/TICKER');await page.getByRole('button',{name:'Add to watchlist',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Enter a ticker');await page.getByRole('button',{name:'Cancel',exact:true}).click();mark('Duplicate and invalid symbols show errors without writing the workspace');
  await add('BRK.B','NYSE');await save();await add('TLT','NASDAQ','FUND');await save();expect(readWatchlist((await read()).data.watchText).at(-1).group).toBe('FUND');await expect(row('NYSE:BRK.B')).toBeVisible();mark('Class-share tickers and fund asset types preserve their listing and group');
  await page.getByRole('textbox',{name:'Search watchlist'}).fill('NVDA');await row('NASDAQ:NVDA').getByRole('button',{name:'NVDA',exact:true}).click();await page.getByRole('button',{name:'Use as Custom',exact:true}).click();await save();await navigate();
  const preRemove=(await read()).data;await row('NASDAQ:NVDA').getByRole('button',{name:'Remove NASDAQ:NVDA from watchlist'}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(row('NASDAQ:NVDA')).toHaveCount(0);await expect(page.getByRole('button',{name:'Undo',exact:true})).toBeFocused();await save();
  let data=(await read()).data;expect(data.preferences.customSymbol).toBe('');expect(data.preferences.focus).toBe(data.preferences.symbol);for(const field of ['levelText','plans','chartDrawings','chartSettings'])expect(data[field]).toEqual(preRemove[field]);
  await page.getByRole('button',{name:'Undo',exact:true}).press('Enter');await expect(row('NASDAQ:NVDA')).toHaveCount(1);await save();expect(readWatchlist((await read()).data.watchText)).toEqual(readWatchlist(preRemove.watchText));mark('Remove does not open company details, clears a removed Custom selection, preserves saved work, and supports keyboard Undo');
  await row('NYSE:KO').getByRole('button',{name:'Remove NYSE:KO from watchlist'}).click();await save();await page.reload();await navigate();await expect(row('NYSE:KO')).toHaveCount(0);mark('Removal persists after refresh');
  await page.locator('.listing-manager').screenshot({path:'docs/qa/watchlist-management-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.getByRole('textbox',{name:'Search watchlist'}).fill('BRK.B');await expect(row('NYSE:BRK.B').getByRole('button',{name:'Remove NYSE:BRK.B from watchlist'})).toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  await page.locator('.listing-manager').screenshot({path:'docs/qa/watchlist-management-mobile.png'});await page.getByRole('button',{name:'Add symbol',exact:true}).click();await expect(page.getByRole('textbox',{name:'Ticker symbol'})).toBeFocused();expect(await page.getByRole('dialog').evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(false);await page.getByRole('dialog').screenshot({path:'docs/qa/watchlist-add-mobile.png'});await page.getByRole('button',{name:'Cancel',exact:true}).click();mark('Add controls, dialog and sticky remove button fit mobile without page overflow');
  // Seed only the isolated runtime to exercise removing the final symbol.
  await save();const current=await read(),response=await fetch(base+'/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json','X-Opening-Bell-Client':'web',Origin:base},body:JSON.stringify({revision:current.revision,data:{...current.data,watchText:'###STOCKS,NYSE:KO'}})});expect(response.status).toBe(200);
  await page.reload();await navigate();await row('NYSE:KO').getByRole('button',{name:'Remove NYSE:KO from watchlist'}).click();await expect(page.getByRole('heading',{name:'Your watchlist is empty'})).toBeVisible();await save();await page.reload();await navigate();await expect(page.getByRole('heading',{name:'Your watchlist is empty'})).toBeVisible();
  await page.goto(base+'/#overview');await tabs.getByRole('button',{name:'Sectors'}).click();await marketButton.click();await expect(etfRows).toHaveCount(11);
  await tabs.getByRole('button',{name:'Movers'}).click();await navigate();await add('KO','NYSE');await save();await expect(row('NYSE:KO')).toHaveCount(1);mark('The final symbol can be removed, sector ETFs remain available with an empty watchlist, and symbols can be added again');
  await page.goto(base+'#overview');await expect(row('NYSE:KO')).toContainText('100.00');await page.locator('.watchlist-panel').getByRole('button',{name:'View all',exact:true}).click();await expect(page).toHaveURL(base+'/#watchlist');await expect(page.locator('.board-grid')).toContainText('100.00');await page.getByRole('button',{name:'Manage symbols'}).click();await expect(row('NYSE:KO')).toContainText('100.00');mark('Overview retains the saved watchlist and View all opens Watchlist with a link to symbol settings');
  for(const width of [320,390,820,1024,1488]){
    await page.setViewportSize({width,height:980});await expect(settingsNav.getByRole('link',{name:'Watchlist',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:`docs/qa/watchlist-settings-${width}.png`,fullPage:true});
  }
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Overview',exact:true}).click();await navigate();await expect(page.locator('.sidebar')).not.toHaveClass(/is-open/);await expect(page.getByRole('button',{name:'Open navigation'})).toHaveAttribute('aria-expanded','false');
  mark('Watchlist settings and menu navigation fit phone, tablet and desktop');
  expect(errors).toEqual([]);writeFileSync('docs/qa/watchlist-management-checks.json',JSON.stringify({result:'passed',checks,errors},null,2)+'\n');
}catch(e){await page.screenshot({path:'docs/qa/watchlist-management-failure.png',fullPage:true});throw e;}finally{await browser.close();}
