import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await mockMarket(page);
  await mockBriefing(page);
  let requests=0;
  const delay=550;
  await page.route('**/api/market/chart?*',async route=>{
    requests++;
    await new Promise(resolve=>setTimeout(resolve,delay));
    await route.fallback();
  });
  await page.goto(runtime.url+'/#overview');
  const chart=(symbol,frame)=>page.getByRole('img',{name:new RegExp(symbol+' Yahoo Finance '+frame+' candlestick chart')});
  await expect(chart('QQQ','4h')).toBeVisible();
  const tests=[];
  async function change(symbol,frame,button,preview){
    await button.scrollIntoViewIfNeeded();
    const count=requests,begin=performance.now();
    await button.click();
    await chart(symbol,frame).waitFor({state:'visible'});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const ms=Math.round(performance.now()-begin);
    const label=page.locator('.chart-footnote');
    if(preview)await expect(label).toContainText('Cached / old history',{timeout:300});
    await expect(label).not.toContainText('Cached / old history');
    await expect(chart(symbol,frame)).toBeVisible();
    expect(requests).toBeGreaterThan(count);
    tests.push({symbol,frame,preview,ms});
  }
  const tab=symbol=>page.getByRole('tab',{name:new RegExp(symbol)});
  const interval=frame=>page.getByRole('region',{name:'SPY chart',exact:true}).getByRole('button',{name:frame,exact:true});
  await change('SPY','4h',tab('SPY'),false);
  await change('QQQ','4h',tab('QQQ'),true);
  await change('SPY','4h',tab('SPY'),true);
  await change('SPY','2m',interval('2m'),false);
  await change('SPY','4h',interval('4h'),true);
  await change('SPY','2m',interval('2m'),true);
  expect(errors).toEqual([]);
  console.log('PASS Correct ticker and interval, stale label until fresh response. Fixture delay '+delay+'ms.',tests);
}finally{await browser.close();await runtime.close();}
