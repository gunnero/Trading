import {optionIdentity} from '../src/data/model-premiums.mjs';
import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {fixture} from '../tests/fixtures/journal.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
const day='2026-12-10',start=Date.parse(day+'T14:30:00Z')/1000;
const trade=fixture({symbol:'QQQ',expiration:day,entryAt:day+'T14:34:00Z',exitAt:day+'T14:40:00Z',fees:1});
const bars=(day,start,prior=false)=>Array.from({length:195},(_,i)=>({
  start,timestamp:start+i*120,end:start+(i+1)*120,sessionDate:day,volume:500,complete:true,
  ohlc:prior?[99.5,99.5,99,100]:i===0?[99,100.4,98.9,100.5]:i===1?[100.4,100.5,99.9,101]:[100.5,101,100.1,101.5],
}));
try{
  const page=await browser.newPage({viewport:{width:1240,height:840}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await mockMarket(page);await mockBriefing(page);
  await page.clock.setFixedTime(new Date('2026-12-11T23:00:00Z'));
  const workspace=runtime.url+'/api/workspace';
  const initial=await(await testFetch(workspace)).json();
  const data={...initial.data,journal:{version:1,trades:[trade]}};
  expect((await testFetch(workspace,{method:'PUT',headers:{'Content-Type':'application/json','X-Opening-Bell-Client':'web'},
    body:JSON.stringify({revision:initial.revision,data})})).ok).toBe(true);
  await page.route('**/api/journal/trading212-cfd?view=performance&journal=1',route=>route.fulfill({json:{
    closes:[{currency:'EUR',at:start*1000,opened:(start-120)*1000,symbol:'TEST',reference:'qa1',orderId:'QA111',result:135}]} }));
  await page.route('**/api/market/trade-history?*',route=>route.fulfill({json:{
    status:'ok',symbol:'NASDAQ:QQQ',timeframe:'2m',provider:'Fixture',observedThrough:start+23400,
    candles:[...bars('2026-12-09',start-86400,true),...bars(day,start)]}}));
  await page.route('**/api/workspace/level-evidence?*',route=>route.fulfill({json:{
    day,versions:[{id:1,date:day,saved:day+'T13:00:00Z',levelText:'LVLS '+day+'\nQQQ|1h|S 100-99'}]}}));
  await page.route('**/api/market/option-history?*',route=>route.fulfill({json:{
    status:'archived',provider:'Fixture',comparison:optionIdentity(trade),observedThrough:start+24000,
    candles:[180,240,300,420].map(delta=>({date:day,timestamp:start+delta,end:start+delta+60,observedThrough:start+24000,
      ohlc:[1,delta===300?1.2:1.1,1,1.2],volume:10,partial:false}))}}));
  await page.goto(runtime.url+'/#journal/reports');
  await page.getByRole('button',{name:'Journal center'}).click();
  const center=page.getByRole('dialog',{name:'Journal center'});
  await expect(center.getByText(/EUR · 1 closed · 1.35 reported/)).toBeVisible();
  await center.locator('summary').filter({hasText:'Assign CFD account'}).click();
  await center.getByRole('checkbox',{name:'Unassigned'}).check();
  await center.getByRole('textbox',{name:'Account label',exact:true}).fill('Practice');
  await center.getByRole('button',{name:'Assign selected'}).click();
  await expect(center.getByText(/Owner label Practice/)).toBeVisible();
  await center.locator('summary').filter({hasText:'Compare broker executions'}).click();
  await center.getByLabel(/Execution CSV or IBKR/).setInputFiles({name:'qa.csv',mimeType:'text/csv',buffer:Buffer.from(
    'Firm,Account,Execution ID,Timestamp UTC,Symbol,Expiration,Type,Strike,Multiplier,Side,Quantity,Price\n'+
    'Other,Private,missing,2026-12-10T15:00:00Z,QQQ,2026-12-10,CALL,100,100,BUY,1,1.44')});
  await expect(center.getByText(/Statement only · no matching journal ID/)).toBeVisible();
  await center.getByRole('button',{name:'Clear comparison'}).click();
  await center.locator('summary').filter({hasText:'Trade lifecycle'}).click();
  await expect(center.getByText(/Final exit/)).toBeVisible();
  await center.locator('summary').filter({hasText:'Export account statement'}).click();
  await center.getByLabel('Include account').uncheck();
  const download=page.waitForEvent('download');
  await center.getByRole('button',{name:'CSV',exact:true}).click();
  expect((await download).suggestedFilename()).toBe('journal-2026-12.csv');
  await center.getByText(/Historical strategy test/).click();
  const form=center.locator('form').filter({hasText:'Reserve sessions'});
  await form.locator('[name=from]').fill('2026-12-07');
  await form.locator('[name=to]').fill(day);
  await form.locator('[name=holdout]').fill('1');
  await form.locator('[name=sample]').selectOption('held');
  for(const name of ['fee','spread','slip'])await form.locator('[name='+name+']').fill('0.01');
  await form.locator('[name=maxBars]').fill('1');
  await form.locator('[name=quantity]').fill('8');
  await form.locator('[name=partial]').check();
  await form.getByRole('button',{name:'Run test'}).click();
  await expect(center.getByText(/First held-out evaluation/)).toBeVisible();
  await expect(center.getByText(/1 modeled fills/)).toBeVisible();
  await center.locator('summary').filter({hasText:'Previous tests'}).click();
  await form.locator('[name=quantity]').fill('2');
  await center.getByRole('button',{name:'Load test'}).click();
  await expect(form.locator('[name=quantity]')).toHaveValue('8');
  await form.getByRole('button',{name:'Run test'}).click();
  await expect(center.getByText(/Previously used dates/)).toBeVisible();
  await center.getByText('Replay recorded option premiums').click();
  await center.getByRole('combobox',{name:/Saved contract/}).selectOption({index:1});
  await center.getByRole('button',{name:'Load premiums'}).click();
  const comparison=center.getByRole('region',{name:'Premium comparison at modeled times'});
  await expect(comparison).toBeVisible();
  await expect(comparison.locator('tbody td').last()).toContainText('0.10');
  await center.getByRole('button',{name:'Next bar'}).click();
  await center.getByRole('button',{name:'Next bar'}).click();
  await expect(center.getByText(/Gap before this bar/)).toBeVisible();
  await center.getByRole('button',{name:'Hide balances'}).click();
  await expect(center.getByText(/Journal details and exports hidden/)).toBeVisible();
  expect(errors).toEqual([]);
  console.log('PASS currency boundaries, lifecycle, export, private sample use, repeated holdout, premium gap and privacy controls');
}finally{await browser.close();await runtime.close();}
