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
import {createDeskMemory} from "../server/desk-memory.mjs";

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  await runtime.stop();
  const auth=openAuthStore({directory:runtime.directory});
  const at=Date.now()-120000,expiry=new Date(at+86400000).toISOString().slice(0,10);
  const {fills}=parseFlexReport(report([execution(),execution({buySell:'SELL',openCloseIndicator:'C',quantity:'-3',tradePrice:'3.10',
    ibExecID:'002.02',ibOrderID:'101',dateTime:'20261124;104800'})]),FLEX_CONFIG);
  fills.forEach((f,i)=>Object.assign(f,{expiration:expiry,at:new Date(at+i*60000).toISOString()}));
  const {token,...config}=FLEX_CONFIG;
  auth.db.prepare('UPDATE ibkr_journal SET config=?,fills=?,revision=1 WHERE id=1').run(JSON.stringify(config),JSON.stringify(fills));
  const leg={key:'fixture',id:123456,symbol:'QQQ',expiry,strike:530,right:'C'};
  const memory=createDeskMemory(auth.db,()=>at-20000);
  const chat=memory.append(null,{question:'Did the retest hold?',data:{generatedAt:new Date(at-20000).toISOString(),
    trackedContract:{...leg,at:at-20000},answer:{text:'Wait for the second candle.'}}});
  const plans=contractPlans({store:deskRecord(auth.db,'contract-plans',[]),now:()=>at-10000,resolve:()=>leg});
  plans.change({action:'create',key:leg.key,entry:2.3,stop:2,target:3,quantity:4,side:'long',fees:0,note:'Saved setup',discussion:{id:chat.id,index:0}});
  auth.close();
  await runtime.start();
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/market/trade-history?*',r=>r.fulfill({json:{status:'unavailable'}}));
  await page.goto(runtime.url+'/#journal/ibkr');
  await page.locator('.journal-trades tbody tr').filter({hasText:'QQQ'}).getByRole('button',{name:'Replay',exact:true}).click({timeout:10000});
  await page.getByText('Ask DESK trade debrief',{exact:true}).click({timeout:10000});
  await expect(page.locator('.trade-debrief')).toContainText('Wait for the second candle.');
  await expect(page.locator('.trade-debrief')).toContainText('planned target');
  await expect(page.locator('.trade-debrief')).toContainText('$228.00');
  await page.setViewportSize({width:360,height:820});
  expect(await page.locator('.fill-review').evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
  console.log('PASS private contract debrief from conversation through a closed partial fill');
}finally{await browser.close();await runtime.close();}
