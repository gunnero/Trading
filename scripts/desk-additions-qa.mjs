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
  page.on('request',req=>{if(req.method()!=='GET'&&new URL(req.url()).pathname!=='/api/options/pins'&&/options|trading212/.test(req.url()))orders.push(req.url());});
  let at=openAt,volume=0,offline=false;
  await page.clock.setFixedTime(new Date(at));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    if(offline)return route.fulfill({json:{status:'offline'}});
    const p=new URL(route.request().url()).searchParams;
    const chain=sampleChain(p.get('symbol'),p.get('expiry')||undefined,at,1,+p.get('center'));
    for(const c of chain.contracts){
      c.volumeAt=at;
      if(c.strike===612&&c.right==='C')Object.assign(c,{oi:10,bidSize:1});
      if(c.strike===612&&c.right==='C')c.volume+=volume;
    }
    if(volume)chain.stock.last+=.42;
    return route.fulfill({json:chain});
  });
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  await page.goto(runtime.url+'/#options/QQQ');
  await button(/^QQQ 612 Call/).click();
  await button('Floating Ask DESK').click();
  const panel=page.getByLabel('Floating conversation');
  await button('Attach selected contract').click();
  await expect(panel.locator('.ask-contract')).toContainText('QQQ 612 Call');
  await panel.locator('textarea').fill('Keep this draft');
  await button('Switch sides').click();
  await panel.locator('textarea').press('Escape');
  await expect(panel).toBeHidden();
  await button('Floating Ask DESK').click();
  await expect(panel.locator('textarea')).toHaveValue('Keep this draft');
  await button('Minimize Ask DESK').click();
  await expect(page.locator('.oc-detail-title')).toContainText('QQQ 612 Call');
  await button('Ask about this contract').click();
  const field=page.getByRole('main').getByLabel('Message Ask DESK');
  await expect(field).toHaveValue(/QQQ 612 Call/);
  await expect(page.locator('.ask-contract')).toContainText('Gamma');
  await field.fill('Show my saved QQQ levels');
  await button('Ask').click();
  await expect(page.getByRole('region',{name:/QQQ 612 Call/})).toContainText('Volume / open interest');
  await button('What changed?').click();
  await expect(page.getByRole('dialog')).toContainText('Since');
  await expect(page.getByRole('dialog')).toContainText('SPY');
  await button('Compare from now').click();
  await page.route('**/api/desk/status',r=>r.fulfill({json:{aiAvailable:true}}));
  await page.reload();
  await field.fill('Review this chart');
  await page.getByLabel('Chart screenshot').setInputFiles({name:'example.png',mimeType:'image/png',buffer:await page.screenshot()});
  await expect(page.getByAltText('Screenshot preview')).toBeVisible();
  await expect(button('Ask')).toBeDisabled();
  await page.getByLabel('Use OpenAI').check();
  await expect(button('Ask')).toBeDisabled();
  await page.getByLabel('Share this screenshot',{exact:false}).check();
  await expect(button('Ask')).toBeEnabled();
  await button('Remove screenshot').click();
  assertSafe();
  function assertSafe(){expect(errors).toEqual([]);expect(orders).toEqual([]);}
  console.log('PASS contract snapshot and local sources');
}finally{await browser.close();await runtime.close();}
