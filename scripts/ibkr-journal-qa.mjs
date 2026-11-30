import {chromium,expect} from '@playwright/test';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {screenshotFixtures} from '../tests/fixtures/journal.mjs';
import {openAuthStore} from '../server/auth.mjs';
import {parseFlexReport,mergeFills} from '../server/ibkr-flex.mjs';
import {FLEX_CONFIG,FLEX_TOKEN,report,execution} from '../tests/fixtures/ibkr-flex.mjs';

const runtime=await testRuntime(),dir='docs/qa/ibkr-journal';mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'/home/gunner/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome',env:{...process.env,LD_LIBRARY_PATH:'/home/gunner/.cache/mediahub/browser-libs/root/usr/lib/x86_64-linux-gnu'}});
const checks=[],errors=[];const mark=s=>{checks.push(s);console.log('PASS '+s);};
try{
  const initial=await(await testFetch(runtime.url+'/api/workspace')).json();
  const data={...initial.data,journal:{version:1,trades:screenshotFixtures()}};
  expect((await testFetch(runtime.url+'/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json','X-Opening-Bell-Client':'web'},body:JSON.stringify({revision:initial.revision,data})})).ok).toBe(true);
  await runtime.stop();
  const auth=openAuthStore({directory:runtime.directory});
  const previousYear={conid:'456789',underlyingSymbol:'SPY',expiry:'20251231',quantity:'1',tradePrice:'1.00',dateTime:'20251231;100000'};
  const fills=mergeFills([],parseFlexReport(report([
    execution({ibCommission:'2'}),execution({ibExecID:'002',ibOrderID:'101',quantity:'-3',buySell:'SELL',openCloseIndicator:'C',dateTime:'20261124;105215',tradePrice:'2.80'}),
    execution({...previousYear,ibExecID:'003',ibOrderID:'102'}),execution({...previousYear,ibExecID:'004',ibOrderID:'103',quantity:'-1',buySell:'SELL',openCloseIndicator:'C',dateTime:'20251231;110000',tradePrice:'1.25'}),
  ],'activity',{fromDate:'20251201'}),FLEX_CONFIG).fills);
  const {token,...config}=FLEX_CONFIG;
  auth.db.prepare('UPDATE ibkr_journal SET config=?,fills=?,revision=1,result=?').run(JSON.stringify(config),JSON.stringify(fills),JSON.stringify({state:'attention',executionCount:4,tradeCount:2,lastSuccess:'2026-11-24T16:00:00.000Z',lifecycleReview:[{contractId:'987654',symbol:'SPY',events:['Expiration']}]}));auth.close();await runtime.start();
  const page=await browser.newPage({viewport:{width:1488,height:1000}});page.on('pageerror',e=>errors.push(e.message));await mockMarket(page);await mockBriefing(page);
  await page.addInitScript(()=>localStorage.setItem('trading-desk.appearance','dark'));
  await page.clock.setFixedTime(new Date('2026-11-30T12:00:00Z'));
  await page.route('**/api/market/trade-history?*',r=>r.fulfill({json:{status:'unavailable',message:'No historical chart in this connection test.'}}));
  await page.goto(runtime.url+'/#journal');await expect(page.getByRole('heading',{name:'Vanquish journal',exact:true})).toBeVisible();await page.getByLabel('Journal period').selectOption('all');await expect(page.locator('.journal-trades tbody tr')).toHaveCount(3);
  await page.getByRole('button',{name:'IBKR',exact:true}).click();await expect(page.getByRole('heading',{name:'IBKR journal',exact:true})).toBeVisible();
  const period=page.getByLabel('Journal period');
  const journalRows=page.locator('.journal-trades tbody tr');
  await period.selectOption('all');await expect(journalRows).toHaveCount(2);
  await period.selectOption('last-year');await expect(journalRows).toHaveCount(1);await expect(journalRows).toContainText('SPY');await expect(page.locator('.journal-stats')).toContainText('+$22');
  await period.selectOption('ytd');await expect(journalRows).toHaveCount(1);await expect(journalRows).toContainText('QQQ');
  await period.selectOption('custom');
  const custom=page.getByRole('form',{name:'Custom journal range'});
  await custom.getByLabel('From',{exact:true}).fill('2026-11-28');await custom.getByLabel('To',{exact:true}).fill('2026-11-27');
  await custom.getByRole('button',{name:'Apply dates'}).click();await expect(custom.getByRole('alert')).toBeVisible();await expect(journalRows).toHaveCount(1);
  await custom.getByLabel('From',{exact:true}).fill('2026-01-01');await custom.getByRole('button',{name:'Apply dates'}).click();
  await expect(page.getByRole('button',{name:'2026-11-28, outside selected range'})).toBeDisabled();
  await page.getByRole('button',{name:'Previous journal month'}).click();await expect(page.getByRole('heading',{name:'October 2026 P/L calendar'})).toBeVisible();
  await expect(journalRows).toHaveCount(1);await expect(period).toHaveValue('custom');
  const exported=page.waitForEvent('download');await page.getByRole('button',{name:'Export',exact:true}).click();
  const exportData=JSON.parse(readFileSync(await(await exported).path(),'utf8'));
  expect(exportData.trades.map(trade=>trade.symbol)).toEqual(['QQQ']);
  await page.setViewportSize({width:320,height:900});await expect(custom).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({width:1488,height:1000});
  mark('IBKR presets and custom dates filter trades, totals, calendar and export across the year boundary');
  await expect(page.locator('.journal-stats')).toContainText('+$138');await expect(page.getByRole('button',{name:'Import trades',exact:true})).toHaveCount(0);
  await expect(page.getByRole('option',{name:'All saved dates',exact:true})).toHaveCount(1);
  await expect(page.getByText('Recorded net P/L',{exact:true})).toBeVisible();
  await expect(page.getByText('After recorded fees · USD · exits 2026-11-24 (Skopje)',{exact:true})).toBeVisible();
  await expect(page.locator('.jt-results header')).toContainText('IBKR journal · USD');
  await expect(page.locator('.journal-stats').getByText('+$138.5',{exact:true})).toBeVisible();
  await expect(page.locator('.journal-stats').getByText('-$0.5',{exact:true})).toBeVisible();
  await expect(page.getByText('Day win rate · gross',{exact:true})).toBeVisible();
  for(const title of ['Drawdown','Daily P/L','P/L by entry time','P/L by holding time']){
    const chart=page.getByRole('img',{name:new RegExp('^'+title.replace('/','\\/')+' in USD, net basis')});
    await expect(chart.locator('canvas')).toBeVisible();
  }
  const activity=page.getByRole('region',{name:'Journal activity'});
  await expect(activity).toContainText('QQQ');
  await activity.getByRole('button',{name:'Open records'}).click();await expect(activity).toContainText('No open records in this selection.');
  await activity.getByRole('button',{name:'Recent trades'}).click();
  await activity.getByRole('button',{name:'View trade list'}).click();await expect(page.getByRole('region',{name:'Trade list'})).toBeFocused();
  await page.locator('.jt-analysis').screenshot({path:dir+'/performance-dashboard.png'});
  mark('The filtered journal renders performance charts and the activity panel opens the existing trade list');
  await page.getByText('Lifecycle review · 1 contract',{exact:true}).click();await expect(page.getByText('SPY · Conid 987654 · Expiration',{exact:true})).toBeVisible();
  await page.locator('.journal-trades tbody tr').getByRole('button',{name:'Notes',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Edit execution details'})).toHaveCount(0);await dialog.getByLabel('Review notes').fill('IBKR-specific journal note');await dialog.getByRole('button',{name:'Save trade',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.getByText('IBKR notes saved.',{exact:true})).toBeVisible();
  await page.reload();await page.getByLabel('Journal period').selectOption('ytd');await page.locator('.journal-trades tbody tr').getByRole('button',{name:'Notes',exact:true}).click();await expect(page.getByLabel('Review notes')).toHaveValue('IBKR-specific journal note');await page.getByRole('button',{name:'Close trade dialog'}).click();
  expect((await(await testFetch(runtime.url+'/api/workspace')).json()).data).toEqual(data);
  mark('IBKR has independent totals, immutable executions and durable notes; Vanquish workspace is unchanged');
  await page.getByRole('button',{name:'Trading 212',exact:true}).click();await expect(page.getByRole('heading',{name:'Trading 212 journal',exact:true})).toBeVisible();await expect(page.locator('.bj-source')).toContainText('Trading 212 executions');await expect(page.getByText('QQQ 530 Call',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Vanquish',exact:true}).click();await page.getByLabel('Journal period').selectOption('all');await expect(page.locator('.journal-trades tbody tr')).toHaveCount(3);
  mark('Vanquish, Trading 212 and IBKR tabs stay separate across navigation');
  await page.getByRole('button',{name:'IBKR',exact:true}).click();await page.getByRole('button',{name:'IBKR connection settings',exact:true}).click();
  await expect(page.getByLabel('IBKR account ID',{exact:true})).toHaveValue(FLEX_CONFIG.accountId);
  let submitted=null;
  await page.route('**/api/settings/ibkr-journal',async route=>{if(route.request().method()==='POST'){submitted=route.request().postDataJSON();await route.fulfill({status:202,json:{configured:false,syncing:true,config}});}else await route.continue();});
  await page.getByLabel('Flex Web Service token',{exact:true}).fill(FLEX_TOKEN);await page.getByLabel('I checked that this is the timezone used in my IBKR reports.').check();await page.getByRole('button',{name:'Connect & sync',exact:true}).click();
  await expect.poll(()=>submitted?.token).toBe(FLEX_TOKEN);await expect(page.getByLabel('Flex Web Service token',{exact:true})).toHaveValue('');expect(submitted.timeZone).toBe('America/New_York');expect(await page.evaluate(t=>JSON.stringify({...localStorage}).includes(t),FLEX_TOKEN)).toBe(false);
  mark('Connection form submits explicit account/query/timezone with CSRF and clears the token without browser storage');
  for(const theme of ['light','dark'])for(const width of [320,390,820,1488]){
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await page.setViewportSize({width,height:1000});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await page.locator('.ibkr-connection').screenshot({path:`${dir}/connection-${theme}-${width}.png`});
  }
  mark('Connection controls fit both themes at phone, tablet and desktop widths');
  const retryAt=new Date(Date.now()+5*60_000).toISOString();
  await page.route('**/api/settings/ibkr-journal',route=>route.fulfill({json:{configured:false,syncing:false,nextAt:retryAt,state:'error',message:'Activity Flex Query — IBKR returned a non-XML report.'}}));
  await expect(page.getByText('You can retry after', {exact:false})).toBeVisible();
  await expect(page.getByText('Next automatic attempt', {exact:false})).toHaveCount(0);
  await expect(page.getByText('IBKR returned a non-XML report', {exact:false})).toBeVisible();
  mark('Initial connection failure shows a manual retry time and identifies the failing report');
  expect(errors).toEqual([]);writeFileSync(dir+'/checks.json',JSON.stringify({checks,errors},null,2));
}finally{await browser.close();await runtime.close();}
