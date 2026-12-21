import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors=[],orders=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(req.method()!=='GET'&&/options|trading212/.test(req.url()))orders.push(req.url());});
  let at=openAt,volume=0,offline=false,move=0;
  await page.clock.setFixedTime(new Date(at));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    if(offline)return route.fulfill({json:{status:'offline'}});
    const p=new URL(route.request().url()).searchParams;
    const chain=sampleChain(p.get('symbol'),p.get('expiry')||undefined,at,1,+p.get('center'));
    for(const c of chain.contracts){
      c.volumeAt=at;
      if(move){c.ask+=move;c.last-=move;c.tradeTime=c.askAt=at+500;}
      if(c.strike===612&&c.right==='C')Object.assign(c,{oi:10,bidSize:1});
      if(c.strike===612&&c.right==='C')c.volume+=volume;
    }
    if(volume)chain.stock.last+=.42;
    return route.fulfill({json:chain});
  });
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  const hide=value=>page.evaluate(hidden=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
    document.dispatchEvent(new Event('visibilitychange'));
  },value);
  await page.route('**/api/journal/ibkr/day',route=>route.fulfill({json:{
    configured:true,day:'2026-12-14',lastSuccess:at,state:'ok',
    groups:[{account:'Example',source:'IBKR sync',stats:{closed:1,net:-42,gross:-40,exits:[{cumulativeNet:-42}]}}]
  }}));
  await page.route('**/api/calendar?*',route=>route.fulfill({json:{status:'ok',source:{name:'Schedule fixture'},data:{events:[
    {impact:'High',title:'Cancelled',date:new Date(openAt+2000).toISOString(),status:'cancelled'},
    {impact:'High',title:'First release',date:new Date(openAt+60000).toISOString(),status:'estimated'},
    {impact:'High',title:'Second release',date:new Date(openAt+120000).toISOString()}
  ]}}}));
  await page.goto(runtime.url+'/#options/QQQ');
  await expect(button(/^QQQ 612 Call/)).toBeVisible();
  await page.locator('.oc-filters summary').click();
  await page.getByLabel('Min volume',{exact:true}).fill('2012');
  await expect(page.locator('.oc-pair button')).toHaveCount(8);
  await button('Save QQQ preset').click();
  await button('Clear filters').click();
  await expect(page.locator('.oc-pair button')).toHaveCount(18);
  await page.reload();
  await expect(button(/^QQQ 612 Call/)).toBeVisible();
  await page.locator('.oc-filters summary').click();
  await button('Load QQQ preset').click();
  await expect(page.locator('.oc-pair button')).toHaveCount(8);
  await button('Clear filters').click();
  await page.locator('.oc-filters summary').click();
  console.log('PASS contract filters and per-symbol preset after reload');
  await button(/^QQQ 612 Call/).click();
  await button('Position size').click();
  const size=page.getByRole('dialog',{name:'Position size'});
  await size.getByLabel('Entry premium ($)').fill('2.50');
  await size.getByLabel('Stop premium ($)').fill('2');
  await size.getByLabel('Risk budget ($)').fill('150');
  await expect(size.locator('output')).toHaveText('3 contracts');
  await size.getByLabel('Round-trip fees per contract ($)').fill('1');
  await expect(size.locator('output')).toHaveText('2 contracts');
  await expect(size).toContainText('$102.00');
  await button('Close dialog').click();
  console.log('PASS planned premium risk and size including fees');
  await button('Contract alerts').click();
  await page.getByLabel('Alert field').selectOption('spread');
  await page.getByLabel('Trigger when').selectOption('below');
  await page.getByLabel('Threshold').fill('3');
  await button('Add alert').click();
  await expect(page.getByRole('dialog')).toContainText('Triggered');
  await button('Close dialog').click();
  await expect(page.locator('.oc-threshold')).toContainText('QQQ 612 Call');
  await page.locator('.oc-threshold button').click();
  await button('Contract alerts · 1').click();
  await button('Remove alert').click();
  await button('Close dialog').click();
  console.log('PASS one-shot spread alert, dismissal and removal');
  const risk=button('Open daily risk');
  await expect(risk).toContainText('-$42.00');
  await risk.click();
  await page.getByLabel('Daily loss limit').fill('40');
  await button('Save limits').click();
  await button('Close dialog').click();
  await expect(risk).toContainText('Loss limit reached');
  console.log('PASS sidebar risk and immediate saved limit warning');
  const countdown=page.locator('.oc-event');
  await expect(countdown).toContainText('First release');
  await expect(countdown).toContainText('Estimated');
  await expect(countdown).toContainText('In 1m 0s');
  at+=61000;
  await page.clock.setFixedTime(new Date(at));
  await expect(countdown).toContainText('Second release');
  console.log('PASS release countdown ignores cancelled events and advances automatically');
  await button('Split view').click();
  const chart=page.locator('.oc-underlying');
  await expect(chart.locator('.price-chart')).toBeVisible();
  await expect(chart).toHaveAttribute('aria-label','QQQ underlying chart');
  const strikeGrid=page.locator('.oc-strikes');
  expect((await strikeGrid.boundingBox()).x).toBeGreaterThan((await chart.boundingBox()).x+280);
  await button('SPY').click();
  await expect(chart).toHaveAttribute('aria-label','SPY underlying chart');
  await expect(chart.locator('.price-chart')).toBeVisible();
  await expect(button(/^SPY 702 Call/)).toBeVisible();
  await page.setViewportSize({width:360,height:800});
  expect((await strikeGrid.boundingBox()).y).toBeGreaterThan((await chart.boundingBox()).y);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await button('Split view').click();
  await page.setViewportSize({width:1440,height:900});
  await button('QQQ').click();
  await expect(button(/^QQQ 612 Call/)).toBeVisible();
  console.log('PASS split chart follows chain symbol and stacks on phone');
  await button(/^QQQ 612 Call/).click();
  const spreads=page.locator('.oc-spread-history');
  await expect(spreads).toContainText('Collecting');
  move=.1;at+=2000;
  await page.clock.setFixedTime(new Date(at));
  await expect(spreads).toContainText('Widening');
  await expect(spreads.locator('svg')).toBeVisible();
  await hide(true);
  move=0;at+=30000;
  await page.clock.setFixedTime(new Date(at));
  await hide(false);
  await expect(spreads).toContainText('Collecting');
  console.log('PASS observed spread movement and gap on return');
  await page.route('**/api/journal/ibkr',route=>route.fulfill({json:{lastSuccess:at,journal:{trades:[
    {firm:'IBKR',account:'Test',entryAt:new Date(at-60000).toISOString(),exitAt:new Date(at).toISOString(),
      quantity:1,multiplier:100,position:'long',entryPrice:2,exitPrice:2.5,fees:1,tags:['Early exit'],review:{break:true,retest:true}}
  ]}}}));
  await button('Day recap').click();
  await button('Weekly report').click();
  const weekly=page.getByRole('dialog');
  await expect(weekly).toContainText('Early exit');
  await expect(weekly).toContainText('Break and retest');
  await expect(weekly).toContainText('$49.00');
  await button('Last full week').click();
  await expect(weekly).toContainText('2026-12-07 – 2026-12-13');
  await button('Close dialog').click();
  console.log('PASS weekly comparison, saved setup and issue breakdown');
  await page.getByLabel('Center strike').focus();
  await page.keyboard.press('Control+k');
  const search=page.getByRole('combobox',{name:'Search the desk'});
  await expect(search).toHaveCount(0);
  await page.getByLabel('Center strike').blur();
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  await search.fill('QQQ');
  await expect(page.locator('#desk-results [role=option]')).toHaveCount(20);
  await expect(page.locator('#desk-results')).not.toContainText('Portfolio Manager');
  await search.fill('QQQ 613');
  await search.press('ArrowDown');
  await expect(search).toHaveAttribute('aria-activedescendant','desk-result-1');
  await search.press('Escape');
  await expect(search).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await search.fill('QQQ 613 put');
  await search.press('Enter');
  await expect(page.locator('.oc-detail-title')).toContainText('QQQ 613 Put');
  await button('Pin contract').click();
  await button('Search Trading Desk').click();
  await search.fill('chart QQQ');
  await search.press('Enter');
  await expect(page.getByRole('dialog',{name:'QQQ details'})).toBeVisible();
  await button('Close dialog').click();
  await button('Overview').click();
  await page.keyboard.press('Meta+k');
  await search.fill('QQQ 613 put');
  await expect(page.getByRole('option',{name:/QQQ 613 Put.*Pinned/})).toBeVisible();
  await search.press('Enter');
  await expect(page.locator('.oc-detail-title')).toContainText('QQQ 613 Put');
  console.log('PASS command palette keyboard controls, chart and pinned contract across pages');
  await page.setViewportSize({width:360,height:800});
  await page.keyboard.press('Control+k');
  await search.fill('chain SPY');
  const palette=page.getByRole('dialog',{name:'Search Trading Desk'});
  expect(await palette.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  await palette.getByRole('option',{name:/SPY options/}).click();
  await expect(button(/^SPY 702 Call/)).toBeVisible();
  expect(errors).toEqual([]);
  expect(orders).toEqual([]);
}finally{await browser.close();await runtime.close();}
