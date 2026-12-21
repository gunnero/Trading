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
  page.on('request',req=>{if(req.method()!=='GET'&&!['/api/options/alerts','/api/options/plans'].includes(new URL(req.url()).pathname)&&/options|trading212/.test(req.url()))orders.push(req.url());});
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>route.fulfill({json:sampleChain('QQQ')}));
  const history=['09','10','11','14'].flatMap(day=>Array.from({length:day==='14'?18:78},(_,i)=>{
    const sessionDate='2026-12-'+day,timestamp=Date.parse(sessionDate+'T14:30Z')/1000+i*300;
    return {sessionDate,timestamp,end:timestamp+300,complete:true,ohlc:[610+i,611+i,609+i,612+i],volume:day==='14'?200:100};
  }));
  expect((await fetch(runtime.url+'/api/market/intraday?symbol=QQQ')).status).toBe(401);
  await page.route('**/api/market/intraday?*',route=>route.fulfill({json:{
    symbol:'QQQ',timeframe:'5m',status:'ok',candles:history,fetchedAt:new Date(openAt).toISOString()
  }}));
  await page.goto(runtime.url+'/#options/QQQ');
  const stats=page.locator('.session-stats');
  await expect(stats).toContainText('2.00×');
  await expect(stats).toContainText('3,600 shares vs 1,800 average');
  console.log('PASS same-time relative volume on the active Options listing');
  await page.route('**/api/market/chart?*',route=>route.fulfill({json:{
    symbol:'QQQ',timeframe:new URL(route.request().url()).searchParams.get('interval'),status:'ok',candles:history.slice(-18)
  }}));
  await page.getByRole('button',{name:'Split view'}).click();
  const chart=page.locator('.oc-underlying');
  await expect(chart.locator('.price-chart')).toHaveAttribute('data-opening-lines','6');
  await chart.getByLabel('Opening range').selectOption('15');
  await expect(chart.locator('.price-chart')).toHaveAttribute('data-opening-lines','2');
  await chart.getByText('Breakout alert',{exact:true}).click();
  await chart.getByText('Watch 15m',{exact:true}).click();
  await expect(chart).toContainText('Watching · 15m');
  await chart.getByText('Watching · 15m breakout · Cancel').click();
  await page.getByRole('button',{name:'Split view'}).click();
  console.log('PASS opening range overlays and opt-in breakout watch');
  await stats.getByText('Practice replay').click();
  const sim=page.getByRole('dialog',{name:'QQQ practice replay'});
  await expect(sim).toContainText('Bar 1 / 78');
  await expect(sim.locator('svg[role="img"] rect')).toHaveCount(1);
  await expect(sim).not.toContainText('688.00');
  await sim.getByText('Practice long').click();
  await sim.getByText('Next candle').click();
  await sim.getByText('Exit practice trade').click();
  await expect(sim).toContainText('Realized 1.00 USD');
  await sim.getByText('Restart & clear').click();
  await expect(sim).toContainText('Realized 0.00 USD');
  await sim.getByText('Play',{exact:true}).click();
  await expect(sim).toContainText('Bar 2 / 78');
  await sim.getByText('Pause',{exact:true}).click();
  await page.setViewportSize({width:360,height:800});
  expect(await sim.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await sim.getByRole('button',{name:'Close dialog'}).click();
  console.log('PASS concealed future candles, practice entry and exit, playback and narrow viewport');
  await page.setViewportSize({width:1440,height:900});
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Workspace').click();
  await button('Move Options chain up').click();
  await button('Move Options chain up').click();
  await page.getByLabel('Setup checklist',{exact:true}).uncheck();
  await page.getByLabel('Underlying chart',{exact:true}).check();
  await page.getByLabel('Chart position').selectOption('right');
  await button('Save layout').click();
  await page.reload();
  await expect(page.locator('.live-checks')).toHaveCount(0);
  await expect(page.locator('.oc-chart-grid')).toHaveAttribute('data-position','right');
  expect((await chart.boundingBox()).x).toBeGreaterThan((await page.locator('.oc-strikes').boundingBox()).x);
  await button('Workspace').click();
  await button('Restore defaults').click();
  await button('Save layout').click();
  await expect(page.locator('.live-checks')).toBeVisible();
  console.log('PASS saved options panel visibility, ordering, chart placement and reset');
  expect(errors).toEqual([]);
  expect(orders).toEqual([]);
}finally{await browser.close();await runtime.close();}
