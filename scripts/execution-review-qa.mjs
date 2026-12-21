import {contractPlans} from '../server/contract-plans.mjs';
import {deskRecord} from '../server/desk-record.mjs';
import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAuthStore} from '../server/auth.mjs';
import {parseFlexReport} from '../server/ibkr-flex.mjs';
import {FLEX_CONFIG,report,execution} from '../tests/fixtures/ibkr-flex.mjs';
import {executionReview} from '../server/execution-review.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  await runtime.stop();
  const auth=openAuthStore({directory:runtime.directory});
  const {fills}=parseFlexReport(report([execution()]),FLEX_CONFIG);
  const at=Date.now()-60000;
  fills[0].at=new Date(at).toISOString();
  fills[0].expiration=new Date(at+86400000).toISOString().slice(0,10);
  const {token,...config}=FLEX_CONFIG;
  auth.db.prepare('UPDATE ibkr_journal SET config=?,fills=?,revision=1 WHERE id=1').run(JSON.stringify(config),JSON.stringify(fills));
  const plans=contractPlans({store:deskRecord(auth.db,'contract-plans',[]),now:()=>at-10000,
    resolve:key=>({key,id:123456,symbol:'QQQ',expiry:fills[0].expiration,strike:530,right:'C'})});
  plans.change({action:'create',key:'fixture',entry:2.3,stop:2,target:3,quantity:4,side:'long',fees:0,note:'Saved setup'});
  auth.close();
  const cache=executionReview(runtime.directory+'/execution-cache',()=>at-500);
  cache.capture({clock:{open:true},status:'ready',contracts:[{symbol:'QQQ',expiry:fills[0].expiration,strike:530,right:'C',
    key:'fixture',mode:1,bid:2.30,ask:2.36,bidAt:at-1000,askAt:at-800}]},()=>({id:123456}));
  cache.close();
  await runtime.start();
  expect((await fetch(runtime.url+'/api/options/execution-review?trade=test')).status).toBe(401);
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/market/trade-history?*',r=>r.fulfill({json:{status:'unavailable'}}));
  await page.goto(runtime.url+'/#journal/ibkr');
  await page.locator('.journal-trades tbody tr').filter({hasText:'QQQ'}).getByRole('button',{name:'Replay',exact:true}).click({timeout:10000});
  await expect(page.locator('.fill-review')).toContainText('$3.00 worse than midpoint');
  await expect(page.locator('.plan-review')).toContainText('Planned 4 · Recorded 3');
  await expect(page.locator('.plan-review')).toContainText('+$0.04');
  await expect(page.locator('.plan-review')).toContainText('No recorded exit');
  console.log('PASS prior verified plan, partial quantity and open execution comparison');
  await page.keyboard.press('Escape');
  await expect(page.locator('.fill-review')).toHaveCount(0);
  await page.getByRole('button',{name:'Overview',exact:true}).click();
  await page.getByRole('button',{name:'Search Trading Desk'}).click();
  const search=page.getByRole('combobox',{name:'Search the desk'});
  await search.fill('Replay QQQ 530');
  await expect(page.getByRole('option',{name:/QQQ 530 Call/})).toBeVisible();
  await search.press('Enter');
  await expect(page.locator('.fill-review')).toContainText('$3.00 worse than midpoint');
  await page.setViewportSize({width:360,height:820});
  expect(await page.locator('.fill-review').evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
  console.log('PASS IBKR execution review from cached quote and saved fill, anonymous rejection and phone width');
}finally{await browser.close();await runtime.close();}
