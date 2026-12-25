import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors=[],actions=[];
  page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(9000);
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);await mockBriefing(page);
  const leg=sampleChain('QQQ').contracts[8],choice={accountId:'QA1',accountLabel:'Fixture',person:'Test',ticker:'SPY',listing:'AMEX:SPY',currency:'USD',zones:[]};
  const post=route=>{
    if(route.request().method()!=='POST')return;
    const command=route.request().postDataJSON();actions.push(command);return command;
  };
  let prices=[],ranges=[];
  await page.route('**/api/desk/setup-alerts',route=>{
    const command=post(route);
    if(command?.action==='range-watch')ranges=[{id:'sample-range',...command,date:'2026-12-14',state:'Armed'}];
    if(command?.action==='range-remove')ranges=[];
    return route.fulfill({json:{enabled:true,ranges,alerts:[],scanState:'ready'}});
  });
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    return route.fulfill({json:sampleChain(p.get('symbol'),p.get('expiry')||undefined,openAt,1,+p.get('center'))});
  });
  await page.route('**/api/options/alerts**',route=>{
    post(route);
    return route.fulfill({json:route.request().url().includes('choices')?{choices:[leg]}:{enabled:true,rules:[],history:[]}});
  });
  await page.route('**/api/options/plans',route=>route.fulfill({json:{plans:[{...leg,id:'plan',created:openAt,side:'long',entry:2,stop:1,target:3}]}}));
  await page.route('**/api/portfolio/insights/alerts',route=>{
    const command=post(route);
    if(command)prices=[{...choice,id:'price-id',revision:1,enabled:true,connected:true,...command}];
    return route.fulfill({json:{rules:prices,choices:[choice]}});
  });
  await page.route('**/api/calendar?*',route=>route.fulfill({json:{status:'ok',data:{events:[
    {id:'sample',title:'Test release',country:'US',impact:'High',date:'2026-12-15T16:00:00Z'}
  ]}}}));
  await page.goto(runtime.url+'/#settings/workspace');
  await page.getByText('Chart shortcuts',{exact:true}).click();
  await page.getByLabel('Trend line drawing key').selectOption('T');
  await expect(page.getByLabel('Expand price chart key').locator('option:has-text("T")').last()).toHaveAttribute('disabled','');
  await page.getByText('Options Chain shortcuts',{exact:true}).click();
  await page.getByLabel('Switch to SPY options key').selectOption('M');
  await page.getByLabel('Notification center shortcut',{exact:true}).selectOption('8');
  await page.goto(runtime.url+'/#overview');
  const price=page.locator('.chart-panel .price-chart').first();
  await price.press('t');
  await expect(page.getByRole('button',{name:'Trend line',exact:true})).toHaveAttribute('aria-pressed','true');
  await price.press('Escape');
  await page.keyboard.press('Control+Shift+8');
  const dialog=page.getByRole('dialog',{name:'Notification center'});
  const act=name=>dialog.getByRole('button',{name,exact:true}).click();
  const toggle=name=>dialog.locator('summary').filter({hasText:name}).first().click();
  await toggle('Manage monitoring and delivery');
  await dialog.getByLabel('Quiet start',{exact:true}).fill('08:00');
  await expect(dialog).toContainText('Quiet hours incomplete');
  await dialog.getByLabel('Quiet end',{exact:true}).fill('08:00');
  await expect(dialog).toContainText('Quiet hours off · Temporary mute off');
  await act('Mute for 1 hour');
  await expect(dialog).toContainText('Quiet hours off · Muted until');
  await act('End temporary mute');
  await expect(dialog).toContainText('Quiet hours off · Temporary mute off');
  await toggle('Create a contract rule');
  await dialog.getByRole('combobox',{name:'Contract',exact:true}).selectOption(leg.key);
  await dialog.getByLabel('Threshold',{exact:true}).fill('45');
  await act('Create contract rule');
  await toggle('Browser contract rules');
  await expect(dialog).toContainText('Bid ($) ≥ 45');
  await dialog.getByLabel('Alert field').selectOption('ask');
  await dialog.getByLabel('Trigger when').selectOption('below');
  await dialog.getByLabel('Require retest').selectOption('bullish');
  await act('Update threshold');
  await expect(dialog).toContainText('bullish retest · Ask ($) ≤ 45');
  await toggle('Watch a saved plan');
  await dialog.getByRole('combobox',{name:'Saved plan',exact:true}).selectOption('plan');
  await act('Watch stop · bid ≤ $1');
  await expect.poll(()=>actions.at(-1)).toEqual({action:'plan',id:'plan',level:'stop'});
  await toggle('Opening ranges');
  await dialog.getByRole('combobox',{name:'Period',exact:true}).selectOption('15');
  await act('Watch range');
  await expect(dialog).toContainText('QQQ · 15m');
  await act('Remove range');
  await expect.poll(()=>actions.at(-1)).toEqual({action:'range-remove',id:'sample-range'});
  await toggle('Portfolio price rules');
  await dialog.getByLabel('Target price').fill('500');await act('Create alert');
  await expect(dialog).toContainText('above 500 USD');
  await act('Edit trigger');
  await dialog.getByLabel('Target price').fill('501');await act('Save changes');
  await expect(dialog).toContainText('above 501 USD');
  await toggle('Economic and earnings reminders');
  await dialog.getByLabel('Upcoming event').selectOption({index:1});await act('Add reminder · 30 min');
  await expect(dialog).toContainText('Reminder saved.');
  await dialog.getByLabel('Remind me before').selectOption('60');await act('Update reminder · 60 min');
  await expect(dialog).toContainText('60 min before release');
  for(const width of [320,390,768,1100]){
    await page.setViewportSize({width,height:850});
    await expect.poll(()=>dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await dialog.getByLabel('Close dialog').click();
  await page.goto(runtime.url+'/#options/QQQ');
  await expect(page.locator('.oc-pair')).toHaveCount(9);
  await page.keyboard.press('m');
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('trading-desk.chain.v1'))?.marketKey)).toBe('SPY');
  await page.getByText('Chain analysis & history',{exact:true}).click();
  await page.getByRole('button',{name:'Greeks & skew',exact:true}).click();
  const table=page.getByRole('table',{name:'Contract Greeks'});
  await page.getByRole('searchbox',{name:'Filter Contract Greeks'}).fill('702');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await table.getByRole('button',{name:'delta'}).click();
  await expect(table.locator('[aria-sort=ascending]')).toContainText('delta');
  await page.getByRole('button',{name:'Reset table',exact:true}).click();
  await expect(table.locator('tbody tr')).toHaveCount(18);
  expect(errors).toEqual([]);
  console.log('PASS notification-center creation and editing, remembered drawing and chain shortcuts, filter and sort');
}finally{await browser.close();await runtime.close();}
