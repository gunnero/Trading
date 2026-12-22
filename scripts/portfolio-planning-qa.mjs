import {chromium,expect} from '@playwright/test';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {marketDay,addDays} from '../src/data/calendar.mjs';
import {allocationPlan} from '../src/data/portfolio-planning.mjs';
const runtime=await testRuntime(),dir='docs/qa/portfolio-planning';mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'/home/gunner/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome',env:{...process.env,LD_LIBRARY_PATH:'/home/gunner/.cache/mediahub/browser-libs/root/usr/lib/x86_64-linux-gnu'}});
const checks=[],errors=[],mark=s=>{checks.push(s);console.log('PASS '+s);};
try{
 for(const path of ['planning','performance?account=missing','calendar?account=missing','reports?year=2026'])expect((await fetch(runtime.url+'/api/portfolio/insights/'+path)).status).toBe(401);
 expect((await testFetch(runtime.url+'/api/portfolio/insights/planning',{method:'POST',headers:{'content-type':'application/json','x-opening-bell-client':'web','X-CSRF-Token':'invalid'},body:'{}'})).status).toBe(403);
 mark('Planning, calendar, performance and annual data require authentication; settings enforce CSRF');
 const before=await (await testFetch(runtime.url+'/api/workspace')).json(),context=await browser.newContext({viewport:{width:1488,height:1100},reducedMotion:'reduce'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await mockMarket(page);await mockBriefing(page);
 const now=Date.now(),iso=new Date(now).toISOString(),day=86400000,people=[{id:'p1',name:'Taylor Fixture'},{id:'p2',name:'Morgan Fixture'}],snapshot={accountValue:1000,cash:800,currency:'USD',holdings:[{ticker:'AMD_US_EQ',name:'Advanced Micro Devices',quantity:2,value:200,price:100,instrumentCurrency:'USD'}]};
 const account=(id,i)=>({id,personId:people[i].id,person:people[i].name,label:'Private Invest',environment:'live',currency:'USD',connected:true,lastSuccess:iso,observedAt:iso,health:'Healthy',connectionHistory:i===0?[{kind:'synced',at:now},{kind:'snapshot',at:now-900000}]:[],concentrations:[],settings:{revision:0,healthEnabled:true,staleMinutes:30,concentrationPercent:null,maxOrderValue:null,targets:{}}});
 const accounts=[account('a1',0),account('a2',1)];let conflict=false,lag=false,unavailable=false,posts=0;
 const planning=()=>({people,accounts:accounts.map(a=>({...a,plan:allocationPlan(snapshot,a.settings.targets)}))});
 const performance=accountId=>({accountId,currency:'USD',index:{points:[{at:now-day,value:100},{at:now,value:110}],ratePercent:10,start:now-day,end:now,reason:null},drawdown:{currentPercent:-5,maxPercent:-10,underwaterDays:2,peakAt:now-3*day,troughAt:now-2*day,recoveredAt:null,recoveryDays:null},comparison:unavailable?{reason:'Not enough overlapping account observations and benchmark closes.',points:[]}:{ratePercent:10,benchmarkPercent:7,start:now-3*day,end:now,benchmarkStart:now-3*day,benchmarkEnd:now,points:[{at:now-3*day,value:100,benchmark:100},{at:now-2*day,value:90,benchmark:103},{at:now,value:110,benchmark:107}]},contributions:{complete:false,rows:[{ticker:'AMD_US_EQ',name:'Advanced Micro Devices',currency:'USD',open:20,realized:10,total:30,missing:0},{ticker:'OLD',name:'Closed holding',currency:'EUR',open:0,realized:-8,total:-8,missing:0}]}});
 const report=q=>({year:q.year,timeZone:q.timeZone,generatedAt:now,people,accounts:accounts.filter(a=>(!q.person||a.personId===q.person)&&(!q.account||a.id===q.account)).map(a=>({...a,performance:{amount:null,ratePercent:null,coverage:'unavailable',reason:'Earlier observations unavailable.'},funding:[{id:'f',at:now,type:'FEE',amount:-1,currency:'USD'}],trades:[{id:1,at:now,name:'AMD',side:'SELL',quantity:1,price:110,priceCurrency:'USD',currency:'USD',realized:10,netValue:110,charges:[{name:'FEE',amount:.25,currency:'EUR'}]}],income:[{id:'d',at:now,name:'AMD',type:'ORDINARY',amount:2,currency:'USD'}],coverage:{funding:now,trades:now,income:now},warnings:['Executions cover imported history; the selected period may be incomplete.']}))});
 await page.route('**/api/portfolio/insights/planning',async route=>{
  if(route.request().method()==='POST'){posts++;expect(route.request().headers()['x-csrf-token']).toBeTruthy();if(conflict)return route.fulfill({status:409,json:{message:'These settings changed in another view. Reload before saving.'}});const b=route.request().postDataJSON(),a=accounts.find(a=>a.id===b.accountId);Object.assign(a.settings,b,{revision:a.settings.revision+1});}
  await route.fulfill({json:planning()});
 });
 await page.route('**/api/portfolio/insights/performance?*',async route=>{if(lag)await new Promise(r=>setTimeout(r,500));await route.fulfill({json:performance(new URL(route.request().url()).searchParams.get('account'))}).catch(()=>{});});
 const today=marketDay(now),soon=addDays(today,1),later=addDays(today,48);
 const calendarHoldings=[
   {ticker:'AMD',name:'Advanced Micro Devices',listing:'NASDAQ:AMD',status:'ok',fetchedAt:iso,events:[{type:'Earnings',date:addDays(today,3),estimated:true},{type:'Ex-dividend',date:later}]},
   ...Array.from({length:7},(_,i)=>({ticker:'UNKNOWN'+i,name:'Unmapped holding '+i,listing:null,status:'unavailable',events:[],message:'No verified market listing.'})),
   {ticker:'EARLY',name:'Early holding',listing:'NASDAQ:EARLY',status:'ok',fetchedAt:iso,events:[{type:'Dividend payment',date:soon}]}
 ];
 await page.route('**/api/portfolio/insights/calendar?*',route=>{
   const query=new URL(route.request().url()).searchParams,offset=Number(query.get('offset')),items=calendarHoldings.slice(offset,offset+8);
   return route.fulfill({json:{accountId:query.get('account'),items,offset,total:calendarHoldings.length,more:offset+items.length<calendarHoldings.length}});
 });

 await page.route('**/api/portfolio/insights/reports?*',route=>{const q=Object.fromEntries(new URL(route.request().url()).searchParams);return route.fulfill({json:q.view==='filters'?{people,accounts}:report(q)});});
 await page.route('**/api/portfolio/insights/reports/refresh',route=>route.fulfill({json:report(route.request().postDataJSON())}));
 await page.goto(runtime.url+'/#insights/monitor');const planningPanel=page.getByRole('region',{name:'Portfolio planning'});await expect(planningPanel).toContainText('Healthy');
 const history=planningPanel.getByRole('table',{name:'Recent account connection history'});
 await expect(history).toContainText('Sync completed');await expect(history).toContainText('Recorded snapshot');
 const healthSwitch=planningPanel.getByRole('switch',{name:'Connection health alerts'});await healthSwitch.uncheck();
 await planningPanel.getByRole('button',{name:'Discard edits'}).click();await expect(healthSwitch).toBeChecked();expect(posts).toBe(0);
 await planningPanel.getByLabel(/Maximum order value/).fill('150');await planningPanel.getByLabel(/Concentration threshold/).fill('15');await planningPanel.getByRole('button',{name:'Save account limits'}).click();await expect(planningPanel.getByRole('button',{name:'Save account limits'})).toBeDisabled();await page.reload();await expect(planningPanel.getByLabel(/Maximum order value/)).toHaveValue('150');
 conflict=true;await planningPanel.getByLabel(/Maximum order value/).fill('200');await planningPanel.getByRole('button',{name:'Save account limits'}).click();await expect(planningPanel.getByRole('alert')).toContainText('changed');await expect(planningPanel.getByLabel(/Maximum order value/)).toHaveValue('200');conflict=false;await planningPanel.getByRole('button',{name:'Discard edits'}).click();await expect(planningPanel.getByLabel(/Maximum order value/)).toHaveValue('150');
 await planningPanel.getByLabel('Planning account').selectOption('a2');await expect(history).toHaveCount(0);await expect(planningPanel).toContainText('No connection history');await expect(planningPanel.getByLabel(/Maximum order value/)).toHaveValue('');await planningPanel.getByLabel('Planning account').selectOption('a1');mark('Account limits persist, stay separate by account, and preserve drafts on revision conflict');
 await page.getByRole('button',{name:'Target allocations',exact:true}).click();await planningPanel.getByLabel('Advanced Micro Devices · target %').fill('50');await expect(planningPanel.getByRole('button',{name:'Save targets & prepare plan'})).toBeDisabled();await planningPanel.getByLabel('Cash · target %').fill('50');await planningPanel.getByRole('button',{name:'Save targets & prepare plan'}).click();await expect(planningPanel).toContainText('Buy 3 shares');await expect(planningPanel).toContainText('$300.00');const planDownload=page.waitForEvent('download');await planningPanel.getByRole('button',{name:'Export review plan'}).click();expect(readFileSync(await (await planDownload).path(),'utf8')).toContain('No orders placed');mark('Allocation targets require 100%, produce the expected review quantities and export without submitting orders');
 const savedPlan=planningPanel.getByRole('region',{name:'Saved rebalance plan'});
 await planningPanel.getByLabel('Advanced Micro Devices · target %').fill('25');
 await expect(planningPanel.getByRole('table',{name:'Current and target weights'})).toContainText('+5.0 pp');
 await expect(savedPlan).toContainText('Buy 3 shares');await expect(savedPlan).toContainText('This plan uses your saved targets.');
 await planningPanel.getByRole('button',{name:'Discard edits'}).click();await expect(planningPanel.getByLabel('Advanced Micro Devices · target %')).toHaveValue('50');
 await planningPanel.getByLabel('Planning account').selectOption('a2');await expect(savedPlan).toContainText('Save targets totaling 100%');await expect(savedPlan.getByRole('button',{name:'Export review plan'})).toBeDisabled();
 await planningPanel.getByLabel('Planning account').selectOption('a1');
 await page.getByRole('button',{name:'Performance',exact:true}).click();await expect(planningPanel.getByRole('img',{name:/return index/})).toBeVisible();await expect(planningPanel).toContainText('Largest observed drawdown');await expect(planningPanel).toContainText('Closed holding');await expect(planningPanel).toContainText('-€8.00');await expect(planningPanel.getByLabel('Performance range')).toHaveValue('1M');await expect(planningPanel.getByRole('table',{name:/Stock return contributions/})).toContainText('EUR');await planningPanel.getByLabel('Benchmark',{exact:true}).selectOption('QQQ');await expect(planningPanel.getByRole('img',{name:/QQQ/})).toBeVisible();await planningPanel.getByLabel('Comparison observation').fill('0');lag=true;await planningPanel.getByLabel('Performance range').selectOption('3M');await expect(planningPanel.getByRole('img',{name:/return index/})).toHaveCount(0);await expect(planningPanel.getByRole('img',{name:/return index/})).toHaveCount(1);lag=false;
 unavailable=true;await planningPanel.getByLabel('Performance range').selectOption('MAX');await expect(planningPanel).toContainText('Not enough overlapping');await expect(planningPanel.getByRole('img',{name:/return index/})).toHaveCount(0);unavailable=false;await planningPanel.getByLabel('Performance range').selectOption('1Y');mark('Benchmark changes and ranges never show another query’s chart; drawdown, closed-stock contributions and insufficient-history states render');
 await page.getByRole('button',{name:'Holdings calendar',exact:true}).click();
 const schedule=planningPanel.getByRole('table',{name:'Scheduled holdings events'});
 await expect(schedule.locator('tbody tr').first()).toContainText('EARLY');await expect(schedule).toContainText('Estimated earnings');
 const filter=planningPanel.getByLabel('Filter Scheduled holdings events');
 await filter.fill('EARLY');
 await expect(schedule.locator('tbody tr').first()).toContainText('EARLY');
 await filter.fill('no matches');
 await expect(schedule.locator('tbody tr')).toHaveCount(0);
 await planningPanel.getByRole('button',{name:'Reset table'}).click();
 await schedule.getByRole('button',{name:'Date',exact:true}).click();
 await expect(schedule.locator('th').first()).toHaveAttribute('aria-sort','ascending');
 await planningPanel.getByRole('button',{name:'Reset table'}).click();
 await expect(planningPanel.getByRole('table',{name:'Unavailable holdings dates'})).toContainText('No verified market listing.');
 await planningPanel.getByRole('button',{name:/Next event after this period/}).click();await expect(schedule).toContainText('Ex-dividend date');await expect(schedule).not.toContainText('Early holding');
 await planningPanel.getByRole('button',{name:'Next 30 days'}).click();await expect(schedule).toContainText('Early holding');
 mark('Calendar merges holding pages in chronological order, distinguishes missing dates and navigates to later published events');

 await page.getByRole('button',{name:'Annual export',exact:true}).click();
 const annual=page.getByRole('region',{name:'Annual accountant export'});
 const coverage=annual.getByRole('table',{name:'Annual record coverage'}),summary=annual.getByRole('table',{name:'Annual currency summary'});
 await expect(coverage.locator('tbody tr')).toHaveCount(5);await expect(summary.locator('tbody tr')).toHaveCount(4);
 await expect(summary).toContainText('€0.25');
 await annual.getByLabel('Account',{exact:true}).selectOption('a1');await expect(summary.locator('tbody tr')).toHaveCount(2);
 const reportDownload=page.waitForEvent('download');await annual.getByRole('button',{name:'Download accountant CSV'}).click();
 const csv=readFileSync(await (await reportDownload).path(),'utf8');
 expect(csv).toContain('Annual accountant export');expect(csv).toContain('Execution charge');expect(csv).toContain('may be incomplete');
 expect(csv).toContain('"a1"');expect(csv).not.toContain('"a2"');
 await annual.getByLabel('Person',{exact:true}).selectOption('p2');await expect(annual.getByLabel('Account',{exact:true})).toHaveValue('');
 await expect(annual.getByLabel('Account',{exact:true}).locator('option')).toHaveCount(2);await expect(summary.locator('tbody tr')).toHaveCount(2);
 mark('Annual coverage, original currencies, person and account scopes, CSV contents and coverage warnings');
 for(const tab of ['monitor','allocation','performance','calendar','annual']){await page.goto(runtime.url+'/#insights/'+tab);await page.getByRole('heading',{level:2}).first().waitFor();for(const width of [320,390,820,1488]){await page.setViewportSize({width,height:1100});await page.waitForTimeout(150);expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1);await page.screenshot({path:`${dir}/${tab}-${width}.png`,fullPage:true});}}
 mark('All five new panels fit 320, 390, 820 and 1488 pixel layouts');
 await annual.getByRole('button',{name:'Privacy settings'}).click();await page.getByRole('button',{name:'Hide names',exact:true}).click();await page.getByRole('button',{name:'Hide balances',exact:true}).click();
 for(const tab of ['monitor','allocation','performance','calendar','annual']){await page.goto(runtime.url+'/#insights/'+tab);const root=page.locator('.pi-page');await expect(root).toContainText(tab==='annual'?'Cash fees':tab==='calendar'?'Estimated earnings':tab==='performance'?'Closed holding':tab==='monitor'?'Reveal names and balances to edit':'Reveal names and balances to change');expect(await root.textContent()).not.toMatch(/Taylor Fixture|Morgan Fixture|Private Invest|\$300\.00|€0\.25|\$150\.00/);if(tab==='annual')await expect(root.getByRole('button',{name:'Download accountant CSV'})).toBeDisabled();if(tab==='allocation')await expect(root.getByRole('button',{name:'Export review plan'})).toBeDisabled();}
 mark('Privacy masks names and monetary values across all new panels, hides sensitive forms and blocks exports');
 await page.route('**/api/portfolio/activity?*',route=>route.fulfill({json:{people,accounts:accounts.map(a=>({...a,personId:'p1'})),statuses:[],total:2,offset:0,more:false,items:new URL(route.request().url()).searchParams.get('kind')==='alerts'?[{eventId:1,at:now,kind:'health',name:'Connection health',message:'Sync failed',accountId:'a1',accountLabel:'Private Invest',person:'Taylor Fixture',environment:'live'},{eventId:2,at:now,kind:'concentration',name:'AMD',message:'Above threshold',accountId:'a1',accountLabel:'Private Invest',person:'Taylor Fixture',environment:'live'}]:[]}}));
 await page.goto(runtime.url+'/#activity');await page.getByRole('button',{name:'Alerts',exact:true}).click();await expect(page.locator('.pa-alert-list')).toContainText('Connection alert');await expect(page.locator('.pa-alert-list')).toContainText('Concentration alert');expect(await page.locator('.pa-alert-list').textContent()).not.toMatch(/shares|Private Invest|Taylor Fixture/);mark('New alert types render in Activity with privacy intact and without order fields');
 expect(posts).toBe(3);expect(errors).toEqual([]);expect(await (await testFetch(runtime.url+'/api/workspace')).json()).toEqual(before);writeFileSync(dir+'/checks.json',JSON.stringify({result:'passed',checks,errors,brokerRequests:'Mocked only. No broker orders or real credentials.'},null,2)+'\n');
}finally{await browser.close();await runtime.close();}
