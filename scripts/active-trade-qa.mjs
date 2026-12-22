import {marketDay} from '../src/data/calendar.mjs';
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
  page.on('request',req=>{if(req.method()!=='GET'&&new URL(req.url()).pathname!=='/api/options/pins'&&new URL(req.url()).pathname!=='/api/options/plans'&&new URL(req.url()).pathname!=='/api/options/trade-notes'&&/options|trading212/.test(req.url()))orders.push(req.url());});
  let at=openAt,volume=0,offline=false;
  await page.clock.setFixedTime(new Date(at));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    if(offline)return route.fulfill({json:{status:'offline'}});
    const p=new URL(route.request().url()).searchParams;
    const chain=sampleChain(p.get('symbol'),p.get('expiry')||undefined,at,1,+p.get('center'));
    for(const c of chain.contracts){
      c.volumeAt=at;
      if(volume&&c.strike===704&&c.right==='P'){c.bid-=.9;c.bidSize=1;}
      if(c.strike===612&&c.right==='C')Object.assign(c,{oi:10,bidSize:1});
      if(c.strike===612&&c.right==='C')c.volume+=volume;
    }
    if(volume)chain.stock.last+=.42;
    return route.fulfill({json:chain});
  });
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  await page.goto(runtime.url+'/#options/QQQ');
  await page.getByText('Liquidity heatmap',{exact:true}).click();
  await expect(page.locator('.liquidity-map button')).toHaveCount(18);
  await button(/^Heatmap QQQ 612 Call/).click();
  const freshLeg=sampleChain('QQQ').contracts.find(c=>c.right==='C'&&c.strike===612);
  await page.route('**/api/options/pins**',route=>route.fulfill({json:route.request().method()==='GET'?
    {pins:[{...freshLeg,ask:freshLeg.ask+.4}]}:{verified:true}}));
  const plan={...freshLeg,id:'demo',entry:3,side:'long',quantity:1,stop:2,target:5,created:at,note:''};
  let submitted;
  await page.route('**/api/options/plans**',route=>{
    if(route.request().method()==='POST')submitted=route.request().postDataJSON();
    return route.fulfill({json:{plans:[plan],lots:[
    {id:'lot',account:'Example',entryAt:at,entry:4,side:'short',quantity:2}],lastSync:at}});});
  const notes=[];
  await page.route('**/api/options/trade-notes',route=>{
    if(route.request().method()==='POST')notes.push({...freshLeg,...route.request().postDataJSON(),id:'demo',at});
    return route.fulfill({json:{notes}});
  });
  const panel=page.getByRole('complementary',{name:'Active trade'});
  await button('Active trade mode').click();
  await expect(panel).toContainText('Live');
  await panel.getByLabel('Trade basis').selectOption('demo');
  await expect(panel).toContainText('Hypothetical plan');
  await panel.getByLabel('Trade basis').selectOption('lot');
  await expect(panel).toContainText('Open at last Flex sync');
  await button('Add note').click();
  await page.getByLabel('How I feel').fill('Calm and focused');
  await button('Save note').click();
  await expect(panel).toContainText('Saved in Journal');
  expect(notes[0].key).toBe(freshLeg.key);
  await page.goto(runtime.url+'/#journal/plans');
  await page.getByText('Live trade notes',{exact:true}).click();
  await expect(page.locator('.trade-notes')).toContainText('Calm and focused');
  await page.goto(runtime.url+'/#overview');
  await expect(panel).toContainText('QQQ 612 Call');
  await page.reload();
  await expect(panel).toContainText('Live');
  await page.setViewportSize({width:390,height:844});
  await expect(panel).toBeInViewport();
  expect(await panel.evaluate(p=>p.scrollWidth<=p.clientWidth)).toBeTruthy();
  await button('Minimize active trade').click();
  await button('Expand active trade').click();
  await panel.getByRole('button',{name:'Open chain'}).click();
  await expect(page.locator('.oc-detail-title')).toContainText('QQQ 612 Call');
  await button('Stop tracking contract').click();
  await expect(panel).toHaveCount(0);
  await page.setViewportSize({width:1440,height:900});
  await button('Ask about this contract').click();
  const field=page.getByRole('main').getByLabel('Message Ask DESK');
  await field.fill('Show my saved QQQ levels');
  await button('Ask').click();
  await button('Create plan from chat').click();
  const modal=page.getByRole('dialog',{name:'Contract plan'});
  await expect(modal.getByLabel('Setup note')).toHaveValue('Show my saved QQQ levels');
  await modal.getByLabel('Stop',{exact:true}).fill('1');
  await modal.getByLabel('Target',{exact:true}).fill('9');
  expect(submitted).toBeUndefined();
  await button('Save contract plan').click();
  await expect(page.getByText('Plan saved · View plans')).toBeVisible();
  expect(submitted.key).toBe(freshLeg.key);
  expect(submitted.discussion.index).toBe(0);
  await button('Follow in Active trade').click();
  await expect(panel).toContainText('Live');
  await button('Minimize active trade').click();
  freshLeg.bid+=1;freshLeg.ask+=1;
  await expect(panel.locator('.at-signal')).toContainText('Premium mid +',{timeout:8500});
  await button('Expand active trade').click();
  await expect(panel.locator('.at-updates')).toContainText('Premium mid +');
  await button('Clear updates').click();
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  at+=7000;
  await page.clock.setFixedTime(new Date(at));
  Object.assign(freshLeg,{bidAt:at,askAt:at,bid:freshLeg.bid+.2,ask:freshLeg.ask+.2});
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const brief=page.getByRole('complementary',{name:'Return briefing'});
  await expect(brief).toContainText('Mid $',{timeout:8500});
  await button('Dismiss return briefing').click();
  await expect(panel.locator('.at-signal')).toBeEmpty();
  await button('Stop tracking contract').click();
  expect(errors).toEqual([]);expect(orders).toEqual([]);
  console.log('PASS active trade');
}finally{await browser.close();await runtime.close();}
