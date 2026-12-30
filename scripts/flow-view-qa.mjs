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
  let at=openAt,offline=false,missing=false,aggregateReads=0,archiveReads=0;
  const reads=()=>[aggregateReads,archiveReads];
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
    if(new URL(route.request().url()).searchParams.has('aggregate')){
      aggregateReads++;
      Object.assign(data.stock,{close:610,callVolume:50000,putVolume:75000,callVolumeAt:at,putVolumeAt:at});
      data.comparisons={peer:{...data.stock,symbol:'SPY',last:701,close:700,callVolume:95000},
        pair:data.contracts.slice(8,10).map(r=>({...r,expiry:data.dates[1],volume:1000}))};
    }
    if(missing){
      delete data.stock.callVolumeAt;
      for(const row of data.contracts){
        delete row.tape;
        row.askAt=at-90000;
      }
    }
    return route.fulfill({json:offline?{...data,status:'offline',cached:true}:data});
  });
  await page.route('**/api/options/observations?*',route=>{
    archiveReads++;
    const {listing,day}=Object.fromEntries(new URL(route.request().url()).searchParams);
    const records=Array.from({length:7},(_,i)=>{
      const stamp=Date.parse(day+'T16:00:00Z')+(i-6)*60000,chain=make(listing,stamp,i);
      return {at:stamp,spot:chain.stock.last,expiry:day,rows:chain.contracts.map(r=>({...r,qualified:true}))};
    });
    return route.fulfill({json:{listing,dates:[day,'2026-12-11','2026-12-10','2026-12-09'],selected:day,records}});
  });
  await page.goto(runtime.url+'/#options/QQQ');
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('QQQ 612 Call').click();
  await expect(page.locator('.oc-comparison')).toBeVisible();
  const summary=page.getByRole('region',{name:'Flow summary'});
  const toggle=page.getByLabel('Show compact summary in Classic');
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  const destination=name=>nav.getByRole('button',{name,exact:true});
  await expect(summary).toHaveCount(0);
  expect(reads()).toEqual([0,0]);
  await button('Open navigation').click();
  await destination('Options Flow').click();
  await expect(page.locator('.sidebar')).not.toHaveClass(/is-open/);
  await expect(page.getByRole('heading',{name:'Options Flow',exact:true})).toBeVisible();
  await button('Jump to Flow summary ↓').click();
  await expect(summary).toBeFocused();
  await expect(summary).toBeInViewport();
  await expect(toggle).not.toBeChecked();
  await expect(summary).toContainText('Calls accounted for 68.0% of session volume');
  await expect(summary).toContainText('Puts accounted for 60.0% of ticker volume');
  await expect(summary).toContainText('unclassified');
  await expect(summary).toContainText('continuous 5m');
  await expect(page).toHaveURL(/#options\/flow$/);
  const view=page.locator('.flow-view');
  await expect(view).toContainText('Price fell in 2 of 2 matched intervals');
  await expect(view).toContainText('calls led in 2 session totals and 0 interval totals');
  await expect(view.locator('.fv-diverge').first()).toContainText('session volume only');
  await expect(view.locator('.fv-diverge').first()).toContainText('Puts led during this interval');
  await expect(view.locator('.fv-print').first()).toContainText('$4,725.00');
  await expect(view.locator('.fv-print').first()).toContainText('Unknown');
  // While reading, ticker totals and tape can drop out independently of
  // the chain. A stale ask also adds a warning above the entire Flow view.
  const pressure=view.locator('.fv-print').first();
  const review=view.locator('.fv-panel').nth(3);
  const measure=()=>view.evaluate(el=>[el.querySelector('.fv-summary'),...el.querySelectorAll('.fv-panel')].slice(0,5)
    .map(node=>node.getBoundingClientRect().top));
  for(const width of [390,1440]){
    await page.setViewportSize({width,height:844});
    await button('Jump to Flow summary ↓').click();
    for(const section of [summary,review]){
      if(section===review)await review.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-130));
      await expect(section).toBeInViewport();
      const before=await measure();
      for(const unavailable of [true,false]){
        missing=unavailable;
        await page.evaluate(()=>window.dispatchEvent(new Event('online')));
        await expect(summary).toContainText(missing?'Waiting for recent IBKR trades':'unclassified');
        await expect(summary).toContainText(missing?'Ticker comparison waiting':'60.0% of ticker volume');
        await expect(pressure).toContainText(missing?'Calls—':'$4,725.00');
        const after=await measure();
        for(const [i,y] of after.entries())expect(Math.abs(y-before[i]),width+'px panel '+i).toBeLessThanOrEqual(1);
      }
    }
  }
  await page.setViewportSize({width:390,height:844});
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
  const context=view.locator('.fc-context');
  const choose=name=>context.getByRole('button',{name,exact:true}).click();
  await expect(context).toContainText('Top 3 of 9 strikes');
  await choose('Open interest');
  await expect(context).toContainText('of open interest');
  await choose('Volume');
  await context.locator('.fc-legs button').first().click();
  await expect(page.locator('.oc-monitor-title')).toContainText('607');
  await choose('0DTE vs later');
  await expect(context).toContainText('0DTE share 69.2%');
  await choose('Open interest');
  await expect(context).toContainText('0DTE share 50.0%');
  await choose('SPY vs QQQ');
  await expect(context).toContainText('Price · Aligned');
  await expect(context).toContainText('Volume · Split');
  await choose('History');
  await expect(context).toContainText('3/3 prior sessions');
  await expect(context).toContainText('1.00× median');
  await context.locator('select').selectOption({index:2});
  await expect(context).toContainText('10:59 New York');
  for(const width of [320,390,720,1440]){
    await page.setViewportSize({width,height:850});
    for(const [index,tab] of ['History','SPY vs QQQ','0DTE vs later','Strike concentration'].entries()){
      await choose(tab);
      expect(await context.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
      if(process.env.DESK_ENGINE==='chromium'&&width===390){
        await page.evaluate(()=>document.documentElement.dataset.theme='dark');
        await page.setViewportSize({width:390,height:1500});
        await context.screenshot({path:'../context-'+index+'.png',style:'.oc-monitor,.offline-review,nav{visibility:hidden!important}'});
      }
    }
    const bad=await view.evaluate(el=>[el,...el.querySelectorAll('.fv-summary,.fv-body,.fv-row,.fv-grid,.fv-map,.fv-sample,.fv-strip,.fv-amount,.fv-timeline,.fv-print')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className));
    expect(bad).toEqual([]);
    if(process.env.DESK_ENGINE==='chromium'&&width===390){
      await page.evaluate(()=>document.documentElement.dataset.theme='dark');
      await page.setViewportSize({width:390,height:1650});
      await summary.screenshot({path:'../summary.png',style:'.oc-monitor,.offline-review,nav{visibility:hidden!important}'});
      await view.locator('.fv-panel').nth(3).screenshot({path:'../timeline.png',style:'.oc-monitor,.offline-review,nav{visibility:hidden!important}'});
      await view.locator('.fv-panel').nth(2).screenshot({path:'../phone.png',style:'.oc-monitor,.offline-review,nav{visibility:hidden!important}'});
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
  await expect(destination('Options Flow')).toHaveAttribute('aria-current','page');
  await expect(destination('Options Chain')).not.toHaveAttribute('aria-current','page');
  await toggle.check();
  await button('Classic').click();
  await expect(page.locator('.oc-comparison')).toBeVisible();
  await expect(view).toHaveCount(0);
  await expect(page.locator('.oc-monitor-title')).toContainText('613');
  await expect(summary).toContainText('68.0% of session volume');
  await expect(summary).not.toContainText('ticker volume');
  const before=reads();
  await page.reload();
  await expect(summary).toContainText('68.0% of session volume');
  await expect(destination('Options Chain')).toHaveAttribute('aria-current','page');
  await expect(page.locator('.oc-monitor-title')).toContainText('613');
  await button('Jump to Flow summary ↓').click();
  await expect(summary).toBeFocused();
  await expect(summary).toBeInViewport();
  await button('Hide summary').click();
  await expect(button('Jump to Flow summary ↓')).toHaveCount(0);
  await expect(summary).toHaveCount(0);
  expect(reads()).toEqual(before);
  await destination('Options Flow').click();
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('.oc-monitor-title')).toContainText('613');
  // Wait for the new view's three archive reads before destroying the document.
  // Verify the complete comparison again on the other side of the reload.
  await choose('History');
  await expect(context).toContainText('3/3 prior sessions');
  await page.reload();
  await expect(view).toContainText('Price fell in 2');
  await choose('History');
  await expect(context).toContainText('3/3 prior sessions');
  await choose('Strike concentration');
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
  await view.getByRole('group',{name:'Comparison interval'}).first().getByRole('button',{name:'1m',exact:true}).click();
  await expect(summary).toContainText('QQQ fell');
  await expect(summary).toContainText('Puts accounted for 98.2% of added volume');
  await expect(summary).toContainText('Calls led the session on those strikes');
  await expect(summary).toContainText('9 matched strikes');
  await expect(page.locator('.oc-volume-alert')).toHaveCount(0);
  await button('Notification center').first().click();
  await expect(page.locator('.desk-inbox')).toContainText('Flow alerts · 1');
  await page.keyboard.press('Escape');
  offline=true;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(view).toContainText('Live comparison paused');
  await expect(summary).toContainText('Flow paused');
  await expect(summary).not.toContainText('accounted for');
  await expect(view.locator('.fv-leg')).toHaveCount(0);
  await expect(context).toContainText('Comparisons paused');
  await expect(context.locator('.fc-legs')).toHaveCount(0);
  await expect(view.locator('.fv-print')).toHaveCount(0);
  await expect(page.getByLabel('Live timeline interval')).toHaveCount(0);
  await view.getByText('Ask DESK about this interval').click();
  await expect(page).toHaveURL(/#ask$/);
  await expect(page.locator('.desk-chat-composer textarea').first()).toHaveValue(/recorded IBKR sample/);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
  console.log('PASS steady Flow under quote and sample changes, Classic opt-in and reload, sidebar, Flow summary, strike concentration, expiry, alignment, same-minute history, phone and desktop sizing, heatmap, selection, paused feed, Ask draft, no options writes');
}finally{await browser?.close();await runtime.close();}
