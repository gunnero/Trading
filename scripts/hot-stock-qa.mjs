if(!process.env.OPENING_BELL_TEST_URL)throw new Error('Use the isolated QA runner.');
import {testFetch} from '../tests/fixtures/auth.mjs';
import {chromium,expect} from '@playwright/test';
import {existsSync,writeFileSync} from 'node:fs';
import {mockMarket,fixtureQuote,indicatorFixture,NOW} from '../tests/fixtures/market.mjs';
const launch={headless:true},executable='/home/gunner/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome',libs='/home/gunner/.cache/mediahub/browser-libs/root/usr/lib/x86_64-linux-gnu';
if(existsSync(executable))launch.executablePath=executable;
if(existsSync(libs))launch.env={...process.env,LD_LIBRARY_PATH:libs};
const browser=await chromium.launch(launch),page=await browser.newPage({viewport:{width:1488,height:1058},reducedMotion:'reduce'});
const errors=[],checks=[],requests=[];page.on('pageerror',e=>errors.push(e.message));
const mark=s=>{checks.push(s);console.log('PASS '+s);};
const url=process.env.OPENING_BELL_TEST_URL,hot=page.getByRole('tab',{name:/TOP \/ HOT/}),custom=page.getByRole('tab',{name:/CUSTOM/});
let mode='bull';
function setup(symbol,timeframe,from){
 const base={...fixtureQuote(symbol),symbol,timeframe,from,bars:[],through:null,dailyStatus:'ok'};
 if(!['NASDAQ:NVDA','NASDAQ:AMD'].includes(symbol))return base;
 const bearish=symbol==='NASDAQ:AMD',price=bearish?491.4:222.7,edge=bearish?491.75:222.6;
 const duration=({'2m':2,'5m':5,'15m':15,'30m':30}[timeframe]||240)*60;
 const end=Date.parse('2026-10-23T20:00Z')/1000;
 const closes=bearish?[492,491,491.4]:[222.4,222.8,222.7];
 base.bars=closes.map((close,i)=>({timestamp:end-(3-i)*duration,end:end-(2-i)*duration,sessionDate:from,open:close,close,low:i===2&&!bearish?222.4:close-.05,high:i===2&&bearish?492:close+.05,closed:true,indicators:{ema9:bearish?491.6:222.65,ema21:bearish?492:222.5,vwap:bearish?492:222.45,pdh:price+4,pdl:price-5,pdc:price-1,sma20:price-3,sma50:price-6,sma100:price-8,sma200:price-12}}));
 base.quote={...base.quote,price};base.through=end;
 if(mode==='bull'&&bearish)base.bars.pop();
 if(mode==='conflict'&&!bearish)base.bars.at(-1).indicators.ema9=220;
 if(mode==='missing')base.bars.at(-1).indicators.vwap=null;
 if(mode==='empty')base.bars=[];
 if(mode==='gap'){
  base.status='insufficient';base.bars=[];base.through=null;
  base.coverage={expected:195,received:194,firstMissing:end-120,recovered:0};
 }
 if(mode==='outage'){base.status='unavailable';base.message='Test source outage';base.bars=[];}
 return base;
}
try{
 await page.clock.install({time:NOW});await mockMarket(page);
 await page.route('**/api/market/setup?*',route=>{const u=new URL(route.request().url()),symbol=u.searchParams.get('symbol'),frame=u.searchParams.get('interval');requests.push({symbol,frame});return route.fulfill({json:setup(symbol,frame,u.searchParams.get('from'))});});
 await page.route('**/api/market/chart?*',route=>{const u=new URL(route.request().url());return route.fulfill({json:indicatorFixture(u.searchParams.get('symbol'),u.searchParams.get('interval'))});});
 await page.goto(url);
 await expect(page.getByRole('tab')).toHaveCount(4);await expect(page.getByLabel('Setup confirmation interval')).toHaveValue('2m');
 await expect(hot).toContainText('NVDA');await expect(hot).toContainText('Bullish · Retest confirmed');await expect(page.locator('.scan-state')).toContainText('Last regular session');
 await expect(page.getByRole('img',{name:/QQQ Yahoo Finance 4h/})).toBeVisible();mark('Four tabs, independent 2m strategy / 4h chart defaults, and automatic bullish Top');
 await hot.click();await expect(page.getByRole('img',{name:/NVDA Yahoo Finance 4h/})).toBeVisible();
 await expect(page.locator('.retest-panel')).toContainText('Retest confirmed');await expect(page.locator('.setup-checks')).toContainText('Aligned');
 await page.getByRole('button',{name:'Levels',exact:true}).click();await expect(page.getByLabel('Chart levels settings')).toContainText('4 h');
 await page.locator('.setup-references summary').click();await expect(page.locator('.setup-references')).toContainText('200 SMA · 1D');
 await page.getByRole('button',{name:'Indicators',exact:true}).click();await expect(page.getByLabel('9 / 21 EMA ribbon')).toBeChecked();
 if(await page.getByRole('button',{name:'Levels',exact:true}).getAttribute('aria-expanded')!=='true')await page.getByRole('button',{name:'Levels',exact:true}).click();await page.getByRole('button',{name:'gunner’s lvls',exact:true}).click();await expect(page.getByRole('link',{name:/Open NVDA chart/})).toHaveAttribute('href',/symbol=NASDAQ%3ANVDA/);await page.keyboard.press('Escape');
 await page.screenshot({path:'docs/qa/hot-stock-desktop.png',fullPage:true});mark('Top uses the correct stock chart, imported levels, default indicators and TradingView identity');
 // Keep the draft tied to NVDA while a completed bearish scan takes over Top.
 await expect(page.getByRole('button',{name:'Review NVDA plan'})).toBeEnabled();await page.getByRole('button',{name:'Review NVDA plan'}).click();
 await expect(page.getByRole('dialog').getByLabel('Setup',{exact:true})).toHaveValue('continuation');mode='conflict';await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await expect(hot).toContainText('AMD');await expect(page.getByRole('dialog',{name:'Save a plan'}).locator('.plan-observation')).toContainText('NVDA');
 await page.getByLabel('Option structure').selectOption('Long call');await page.getByLabel('Planned expiration').fill('2026-10-30');await page.getByRole('button',{name:'Save plan'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.locator('.workspace-save-status')).toContainText('Workspace saved');
 const saved=await (await page.request.get(url+'/api/workspace')).json();expect(saved.data.plans[0].symbol).toBe('NVDA');expect(saved.data.plans[0].marketKey).toBe('NASDAQ:NVDA');expect(saved.data.plans[0].thesis).toContain('EMA 9/21 and VWAP');
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Overview',exact:true}).click();
 await expect(page.getByRole('img',{name:/AMD Yahoo Finance 4h/})).toBeVisible();await expect(page.locator('.retest-panel')).toContainText('Bearish');
 await page.locator('.scan-details summary').click();await expect(page.locator('.scan-table>div').filter({hasText:'NVDA'})).toContainText('Indicator conflict');await page.locator('.scan-details summary').click();mark('Bearish retests qualify; EMA conflict removes bullish Top, and saved plans retain their original symbol');
 await custom.click();await page.getByLabel('Custom watchlist stock').selectOption('NASDAQ:TSLA');await expect(page.getByRole('img',{name:/TSLA Yahoo Finance 4h/})).toBeVisible();
 await page.getByLabel('Setup confirmation interval').selectOption('5m');await expect.poll(()=>requests.some(r=>r.symbol==='NASDAQ:TSLA'&&r.frame==='5m')).toBeTruthy();
 await expect(page.locator('.workspace-save-status')).toContainText('Workspace saved');await page.reload();
 await expect(custom).toHaveAttribute('aria-selected','true');await expect(page.getByLabel('Custom watchlist stock')).toHaveValue('NASDAQ:TSLA');await expect(page.getByLabel('Setup confirmation interval')).toHaveValue('5m');
 await expect(page.getByRole('img',{name:/TSLA Yahoo Finance 4h/})).toBeVisible();
 expect(await page.getByLabel('Custom watchlist stock').locator('option').allTextContents()).not.toContain('NQ1! · CME_MINI');mark('Custom stock and setup interval persist independently of the primary ticker and chart interval');
 let release;const held=new Promise(r=>release=r);
 await page.route('**/api/market/chart?symbol=NASDAQ%3AAMD&interval=4h',async route=>{await held;await route.fallback();});
 await page.getByLabel('Custom watchlist stock').selectOption('NASDAQ:AMD');await expect(page.getByRole('heading',{name:'Loading chart…'})).toBeVisible();
 await page.getByLabel('Custom watchlist stock').selectOption('NASDAQ:TSLA');release();await expect(page.getByRole('img',{name:/TSLA Yahoo Finance 4h/})).toBeVisible();await expect(page.getByRole('img',{name:/AMD Yahoo Finance/})).toHaveCount(0);
 mark('Late Custom chart responses cannot replace the newly selected stock');
 await page.getByLabel('Custom watchlist stock').selectOption('NYSE:TSM');await expect(page.getByRole('img',{name:/TSM Yahoo Finance 4h/})).toBeVisible();
 if(await page.getByRole('button',{name:'Levels',exact:true}).getAttribute('aria-expanded')!=='true')await page.getByRole('button',{name:'Levels',exact:true}).click();await page.getByRole('button',{name:'gunner’s lvls',exact:true}).click();await expect(page.getByRole('link',{name:/Open TSM chart/})).toHaveAttribute('href',/symbol=NYSE%3ATSM/);await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
 await page.screenshot({path:'docs/qa/custom-stock-mobile.png',fullPage:true});mark('NYSE custom symbols retain exchange identity; selector and charts fit mobile');
 await page.setViewportSize({width:1488,height:1058});mode='missing';await page.getByLabel('Setup confirmation interval').selectOption('2m');await hot.click();
 await expect(hot).toContainText('No qualifying setup');await expect(page.getByRole('heading',{name:'No qualifying setup',exact:true})).toBeVisible();
 await page.locator('.scan-details summary').click();await expect(page.locator('.scan-table>div').filter({hasText:'NVDA'})).toContainText('Indicators unavailable');
 await page.screenshot({path:'docs/qa/hot-stock-no-match.png',fullPage:true});mark('Missing VWAP leaves no Top pick instead of a fabricated winner');
 mode='gap';await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await expect(page.locator('.scan-table>div').filter({hasText:'NVDA'})).toContainText(/194\/195 candles · first missing at .*21:58 Skopje/);
 await expect(hot).toContainText('No qualifying setup');
 mode='outage';await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await expect(page.locator('.scan-table>div').filter({hasText:'NVDA'})).toContainText('Data unavailable');await expect(hot).toContainText('No qualifying setup');
 await custom.click();await expect(page.locator('.workspace-save-status')).toContainText('Workspace saved');
 const state=await (await page.request.get(url+'/api/workspace')).json();state.data.watchText=state.data.watchText.replace('NYSE:TSM,','');
 const response=await testFetch(url+'/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json','X-Opening-Bell-Client':'web'},body:JSON.stringify({revision:state.revision,data:state.data})});expect(response.status).toBe(200);
 await page.reload();await expect(page.getByLabel('Custom watchlist stock')).toHaveValue('');await expect(page.getByRole('heading',{name:'Choose a watchlist stock'})).toBeVisible();
 await expect(page.getByRole('img',{name:/TSM Yahoo Finance/})).toHaveCount(0);mark('Removing the saved Custom stock from the watchlist clears its chart safely');
 expect(errors).toEqual([]);mark('Failed source requests remain visible as scan gaps with no uncaught exceptions');
 writeFileSync('docs/qa/hot-stock-checks.json',JSON.stringify({result:'passed',checks,errors},null,2)+'\n');
}catch(e){await page.screenshot({path:'docs/qa/hot-stock-failure.png',fullPage:true});throw e;}finally{await browser.close();}
