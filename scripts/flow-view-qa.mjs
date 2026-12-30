import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';
const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
  page.setDefaultTimeout(7000);
  const errors=[],writes=[];
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,160));});
  page.on('request',r=>{if(r.method()!=='GET'&&r.url().includes('/options/'))writes.push(r.url());});
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);
  await mockBriefing(page);
  let at=openAt,offline=false;
  function make(symbol,t,n){
    const data=sampleChain(symbol,undefined,t);
    for(const row of data.contracts){
      row.volume=(row.right==='C'?3000+Math.round(n*10):1200+Math.round(n*40)+Math.max(0,Math.round((n-6)*500)));
      row.volumeAt=t;
      row.tape={start:t-60000,prints:3,last:t-350,ask:[3,30000],bid:[2,15000],unknown:[1,7500]};
    }
    data.stock.last+=.1*(6-n);
    return data;
  }
  await page.route('**/api/options/chain?*',route=>{
    const symbol=new URL(route.request().url()).searchParams.get('symbol');
    const data=make(symbol,at,6+(at-openAt)/60000);
    if(new URL(route.request().url()).searchParams.has('aggregate'))
      Object.assign(data.stock,{callVolume:50000,putVolume:75000,callVolumeAt:at,putVolumeAt:at});
    return route.fulfill({json:offline?{...data,status:'offline',cached:true}:data});
  });
  await page.route('**/api/options/observations?*',route=>{
    const {listing,day}=Object.fromEntries(new URL(route.request().url()).searchParams);
    const records=Array.from({length:7},(_,i)=>{
      const stamp=openAt+(i-6)*60000,chain=make(listing,stamp,i);
      return {at:stamp,spot:chain.stock.last,expiry:day,rows:chain.contracts.map(r=>({...r,qualified:true}))};
    });
    return route.fulfill({json:{listing,dates:[day],selected:day,records}});
  });
  await page.goto(runtime.url+'/#options/QQQ');
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('QQQ 612 Call').click();
  await expect(page.locator('.oc-comparison')).toBeVisible();
  await button('Flow').click();
  await expect(page).toHaveURL(/#options\/flow$/);
  const view=page.locator('.flow-view');
  await expect(view).toContainText('Price fell in 2 of 2 matched intervals');
  await expect(view).toContainText('calls led in 2 session totals and 0 interval totals');
  await expect(view.locator('.fv-diverge').first()).toContainText('session volume only');
  await expect(view.locator('.fv-diverge').first()).toContainText('Puts led during this interval');
  await expect(view.locator('.fv-print').first()).toContainText('$4,725.00');
  await expect(view.locator('.fv-print').first()).toContainText('Unknown');
  await button('Contracts').click();
  await expect(view.locator('.fv-print').first()).toContainText('Calls54');
  await button('Gross premium').click();
  await page.getByLabel('Session timeline interval').selectOption({index:2});
  await expect(view.locator('.fv-timeline').first()).toContainText('Calls +90');
  await expect(view.locator('.fv-timeline').first()).toContainText('Puts +360');
  await expect(page.locator('.oc-monitor-title')).toContainText('612');
  await expect(page.locator('.oc-comparison')).toHaveCount(0);
  await expect(view.locator('.fv-map').first().getByRole('button')).toHaveCount(18);
  await expect(view.locator('.fv-row').first()).toBeVisible();
  await page.locator('[aria-label="Review measure"]').selectOption('recent');
  await expect(view.locator('.fv-sample')).toHaveCount(0);
  await page.locator('[aria-label="Review measure"]').selectOption('cumulative');
  for(const width of [320,390,720,1440]){
    await page.setViewportSize({width,height:850});
    const bad=await view.evaluate(el=>[el,...el.querySelectorAll('.fv-body,.fv-row,.fv-grid,.fv-map,.fv-sample,.fv-strip,.fv-amount,.fv-timeline,.fv-print')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className));
    expect(bad).toEqual([]);
    if(process.env.DESK_ENGINE==='chromium'&&width===390){
      await page.evaluate(()=>document.documentElement.dataset.theme='dark');
      await page.setViewportSize({width:390,height:1650});
      await view.locator('.fv-panel').nth(2).screenshot({path:'../timeline.png',style:'.oc-monitor,.offline-review,nav{visibility:hidden!important}'});
      await view.locator('.fv-panel').nth(1).screenshot({path:'../phone.png',style:'.oc-monitor,.offline-review,nav{visibility:hidden!important}'});
    }
  }
  await button('Ticker totals').click();
  await expect(view).toContainText('Ticker Puts · Displayed Calls');
  await expect(view).toContainText('P/C 1.50');
  await expect(view).not.toContainText('undefined');
  await button('Displayed strikes').click();
  await button('OI').click();
  await view.locator('.fv-map').first().getByRole('button',{name:/Inspect QQQ 613 Put/}).click();
  await expect(page.locator('.oc-monitor-title')).toContainText('613');
  await button('Classic').click();
  await expect(page.locator('.oc-comparison')).toBeVisible();
  await expect(view).toHaveCount(0);
  await expect(page.locator('.oc-monitor-title')).toContainText('613');
  await button('Flow').click();
  await page.reload();
  await expect(view).toContainText('Price fell in 2');
  await view.locator('summary').filter({hasText:'Flow alerts'}).click();
  await button('Flow alerts · Off').click();
  await page.getByLabel('Window (min)').selectOption('1');
  await page.getByLabel('Extra contracts').selectOption('100');
  await page.getByLabel('P/C change').selectOption('0.1');
  for(let i=1;i<=6;i++){
    at=openAt+i*10000;
    await page.clock.setFixedTime(new Date(at));
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await expect(view).toContainText('Observing '+i*10+' / 300 sec');
  }
  await expect(page.getByLabel('Live timeline interval')).toBeVisible();
  await expect(page.locator('.oc-volume-alert')).toHaveCount(0);
  await button('Notification center').first().click();
  await expect(page.locator('.desk-inbox')).toContainText('Flow alerts · 1');
  await page.keyboard.press('Escape');
  offline=true;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(view).toContainText('Live comparison paused');
  await expect(view.locator('.fv-leg')).toHaveCount(0);
  await expect(view.locator('.fv-print')).toHaveCount(0);
  await expect(page.getByLabel('Live timeline interval')).toHaveCount(0);
  await view.getByText('Ask DESK about this interval').click();
  await expect(page).toHaveURL(/#ask$/);
  await expect(page.locator('.desk-chat-composer textarea').first()).toHaveValue(/recorded IBKR sample/);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
  console.log('PASS Classic, Flow, matched history, phone and desktop sizing, heatmap, selection, paused feed, Ask draft, no options writes');
}finally{await browser?.close();await runtime.close();}
