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
  await page.goto(runtime.url+'/#options/QQQ');
  await expect(button(/^QQQ 612 Call/)).toBeVisible();
  await button(/^QQQ 612 Call/).click();
  await button('Pin contract').click();
  await button('Compare').click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByLabel('Contract 1')).toHaveValue(/612-C$/);
  await expect(dialog).toContainText('$439.00');
  await expect(dialog).toContainText('Thin size, Low OI');
  await button('4 contracts').click();
  await expect(dialog.locator('select')).toHaveCount(4);
  const fourth=dialog.getByLabel('Contract 4');
  await fourth.selectOption({label:'QQQ 615 Put'});
  await expect(fourth).toHaveValue(/615-P$/);
  await page.setViewportSize({width:360,height:800});
  expect(await dialog.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
  await button('Close dialog').click();
  await page.setViewportSize({width:1440,height:900});
  console.log('PASS selected and pinned contracts, comparison metrics, four contracts and phone layout');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expect(page.locator('[data-tick]')).toHaveCount(0);
  move=.05;
  await expect(page.locator('.oc-pair .oc-col-6 [data-tick=up]').first()).toBeAttached();
  await expect(page.locator('.oc-pair .oc-col-4 [data-tick=down]').first()).toBeAttached();
  await expect(page.locator('[data-tick]')).toHaveCount(0);
  await page.emulateMedia({reducedMotion:'reduce'});
  console.log('PASS live bid/ask and premium highlighting clears after movement');
  expect(errors).toEqual([]);
  expect(orders).toEqual([]);
}finally{await browser.close();await runtime.close();}
