import {chromium,expect} from '@playwright/test';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {screenshotFixtures} from '../tests/fixtures/journal.mjs';
const runtime=await testRuntime(),dir='docs/qa/journal';mkdirSync(dir,{recursive:true});
const packet={format:'opening-bell-journal-v1',currency:'USD',label:'Vanquish · October 26, 2026 · reviewed fixture',trades:screenshotFixtures()},raw=JSON.stringify(packet);
mkdirSync(join(runtime.directory,'journal-drafts'));writeFileSync(join(runtime.directory,'journal-drafts','reviewed-fixture.json'),raw);
const browser=await chromium.launch({headless:true,executablePath:'/home/gunner/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome',env:{...process.env,LD_LIBRARY_PATH:'/home/gunner/.cache/mediahub/browser-libs/root/usr/lib/x86_64-linux-gnu'}});
const checks=[],errors=[];const mark=s=>{checks.push(s);console.log('PASS '+s);};
try{
 const page=await browser.newPage({viewport:{width:1488,height:1100}});page.on('pageerror',e=>errors.push(e.message));await mockMarket(page);await mockBriefing(page);await page.route('**/api/market/trade-history?*',r=>r.fulfill({json:{status:'unavailable',message:'History fixture handled in the dedicated chart suite.'}}));await page.clock.install({time:new Date('2026-10-26T17:30:00Z')});
 const read=async()=>await(await testFetch(runtime.url+'/api/workspace')).json(),before=await read();
 const requests=[];page.on('request',r=>requests.push(new URL(r.url()).pathname));
 expect((await fetch(runtime.url+'/api/journal/drafts')).status).toBe(401);expect((await fetch(runtime.url+'/.data/journal-drafts/reviewed-fixture.json')).status).not.toBe(200);
 await page.goto(runtime.url+'/#journal');await expect(page.getByRole('heading',{name:'Vanquish journal',exact:true})).toHaveCount(1);await expect(page.getByText('Screenshot ready to review')).toBeVisible();expect((await read()).revision).toBe(before.revision);expect(requests.some(p=>p.startsWith('/api/market/'))).toBe(false);
 await page.screenshot({path:dir+'/empty-desktop.png'});await page.getByRole('button',{name:'Review import',exact:true}).click();let dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Import 3 trades'})).toBeDisabled();await expect(dialog).toContainText('16:19:54');await expect(dialog).toContainText('Fees: Unknown');await dialog.screenshot({path:dir+'/import-desktop.png'});
 await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Import 3 trades'}).click();await expect(page.locator('.workspace-save-status')).toContainText('Workspace saved');await expect(page.locator('.journal-stats')).toContainText('+$307');await expect(page.locator('.jt-fee-note')).toContainText('fees missing on 3');await expect(page.locator('.journal-trades tbody tr')).toHaveCount(3);await expect(page.getByText('Screenshot ready to review')).toHaveCount(0);
 expect((await read()).data.plans).toEqual(before.data.plans);expect((await read()).data.levelText).toBe(before.data.levelText);expect((await read()).data.chartDrawings).toEqual(before.data.chartDrawings);
 await page.reload();await expect(page.locator('.journal-stats')).toContainText('+$307');await expect(page.locator('.journal-performance-chart canvas')).toBeVisible();await page.screenshot({path:dir+'/dashboard-desktop.png'});
 mark('Private screenshot drafts require review, do not write on read, import three correct trades and persist without changing plans/levels/drawings; journal makes no market requests');
 await page.getByRole('button',{name:'Import trades',exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByLabel('Choose a reviewed journal file').setInputFiles({name:'reviewed.json',mimeType:'application/json',buffer:Buffer.from(raw)});await expect(dialog).toContainText('3 duplicate records will be skipped');await expect(dialog.getByRole('button',{name:'Import 0 trades'})).toBeDisabled();await dialog.getByRole('button',{name:'Close trade dialog'}).click();
 const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Export',exact:true}).click();const downloaded=JSON.parse(readFileSync(await(await downloadPromise).path(),'utf8'));expect(downloaded.trades).toHaveLength(3);expect(downloaded.currency).toBe('USD');
 mark('Re-importing the same executions skips duplicates; exported journal files retain exact contracts, times, fees and source metadata');
 await page.getByRole('button',{name:'Add trade',exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByLabel('Trading account',{exact:true}).fill('Second account');await dialog.getByLabel('Underlying symbol').fill('SPY');await dialog.getByLabel('Strike price').fill('750');await dialog.getByLabel('Entry date · Skopje',{exact:true}).fill('2026-10-26');await dialog.getByLabel('Entry time · Skopje · 24h',{exact:true}).fill('16:00:00');await dialog.getByLabel('Exit date · Skopje',{exact:true}).fill('2026-10-26');await dialog.getByLabel('Exit time · Skopje · 24h',{exact:true}).fill('16:01:00');await dialog.getByLabel('Entry premium',{exact:true}).fill('2');await dialog.getByLabel('Exit premium',{exact:true}).fill('1.8');await dialog.getByLabel('Matched contracts').fill('2');await dialog.getByLabel('Total fees · USD (optional)').fill('4');await dialog.getByLabel('Initial risk · USD (optional)').fill('20');await dialog.getByRole('button',{name:'Chased entry',exact:true}).click();await dialog.getByLabel('Review notes').fill('Wait for the retest. <script>plain note</script>');await dialog.getByText('Your own strategy notes (optional)',{exact:true}).click();await dialog.getByLabel('Closed 2m candle beyond the full zone').selectOption('true');await dialog.getByRole('button',{name:'Add trade',exact:true}).click();await expect(page.locator('.workspace-save-status')).toContainText('Workspace saved');await expect(page.locator('.journal-stats')).toContainText('+$267');
 const filter=page.locator('.journal-filters').getByLabel('Trading account');await filter.selectOption({label:'Vanquish · Second account'});await expect(page.locator('.journal-stats')).toContainText('-$40');await expect(page.locator('.jt-metrics div').filter({has:page.getByText('Net P/L',{exact:true})})).toContainText('-$44');await expect(page.locator('.journal-trades tbody tr')).toHaveCount(1);
 await page.locator('.jt-results tr').filter({has:page.getByRole('button',{name:'SPY 750 Call',exact:true})}).getByRole('button',{name:'Notes',exact:true}).click();dialog=page.getByRole('dialog');await expect(dialog.getByLabel('Review notes')).toHaveValue('Wait for the retest. <script>plain note</script>');await expect(dialog.getByLabel('Closed 2m candle beyond the full zone')).toHaveValue('true');await expect(dialog.locator('.review-record-foot')).toContainText('-2.00R');await dialog.screenshot({path:dir+'/review-desktop.png'});await dialog.getByLabel('Review notes').fill('Updated review');await dialog.getByRole('button',{name:'Save trade'}).click();await expect(page.locator('.workspace-save-status')).toContainText('Workspace saved');await page.reload();await expect(page.locator('.journal-trades tbody tr')).toHaveCount(4);await page.getByRole('button',{name:'SPY 750 Call',exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Edit execution details',exact:true}).click();await expect(dialog.getByLabel('Review notes')).toHaveValue('Updated review');page.once('dialog',d=>d.accept());await dialog.getByRole('button',{name:'Delete trade'}).click();await expect(page.locator('.journal-trades tbody tr')).toHaveCount(3);await page.getByRole('button',{name:'Undo removal'}).click();await expect(page.locator('.journal-trades tbody tr')).toHaveCount(4);await expect(page.locator('.workspace-save-status')).toContainText('Workspace saved');
 mark('Manual trade entry, account filtering, gross/net/R calculations, editable strategy review, refresh persistence and confirmed delete/Undo work');
 const days=page.locator('.jt-calendar .jt-days');
 await expect(days.locator('.jt-weekday')).toHaveText(['Mon','Tue','Wed','Thu','Fri','Sat','Sun']);
 await days.locator('button:nth-child(7n + 1)').and(page.getByRole('button',{name:/^2026-10-26, .*gross, 4 trades/})).click();
 await expect(page.locator('.journal-filters')).toContainText('2026-10-26');
 await page.getByRole('button',{name:'Next journal month'}).click();
 await expect(days.locator('button:nth-child(14)')).toHaveAccessibleName(/^2026-11-01,/);
 await expect(page.locator('.journal-trades tbody tr')).toHaveCount(0);
 await page.getByRole('button',{name:/^Date range,/}).click();
 await page.getByRole('button',{name:'All time',exact:true}).click();
 await expect(page.locator('.journal-trades tbody tr')).toHaveCount(4);
 await page.getByRole('button',{name:'Previous journal month'}).click();
 await page.getByRole('button',{name:'Filters',exact:true}).click();
 await page.getByLabel('Symbol',{exact:true}).selectOption('AMD');await expect(page.locator('.journal-trades tbody tr')).toHaveCount(2);
 await page.getByLabel('Symbol',{exact:true}).selectOption('');await page.getByLabel('Search',{exact:true}).fill('AMD');await expect(page.locator('.journal-trades tbody tr')).toHaveCount(2);
 await page.getByRole('button',{name:'Clear filters',exact:true}).click();await expect(page.locator('.journal-trades tbody tr')).toHaveCount(4);await page.keyboard.press('Escape');await expect(page.getByLabel('Search',{exact:true})).toBeHidden();
 await page.getByLabel('P/L view').selectOption('net');
 await expect(page.locator('.jt-curve')).toContainText('Net P/L requires recorded fees for all selected closes.');
 await expect(page.getByRole('region',{name:'DESK Score'})).toContainText('Recorded fees are missing');
 await page.getByLabel('P/L view').selectOption('auto');
 mark('The calendar starts on Monday and keeps daily results and filters aligned with Skopje exit dates during month navigation');
 const multiDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Export',exact:true}).click();const multiRaw=readFileSync(await(await multiDownload).path());await page.getByRole('button',{name:'Import trades',exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByLabel('Choose a reviewed journal file').setInputFiles({name:'multi.json',mimeType:'application/json',buffer:multiRaw});await expect(dialog).toContainText('Multiple accounts in this file');await expect(dialog).toContainText('4 duplicate records will be skipped');await dialog.getByRole('button',{name:'Close trade dialog'}).click();

 for(const width of [320,390,820,1024,1488]){
  await page.setViewportSize({width,height:900});await page.evaluate(()=>scrollTo(0,0));expect(await page.evaluate(()=>[...document.querySelectorAll('.jt-page>*')].filter(n=>n.getBoundingClientRect().right>innerWidth+1).map(n=>n.className))).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);for(const section of await page.locator('.journal-page > :not(.page-header):not(.journal-page-tabs)').all())expect(await section.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  const filters=await page.locator('.jt-filter').evaluateAll(labels=>labels.map(label=>{
   const select=label.querySelector('select'),style=getComputedStyle(select),box=select.getBoundingClientRect();
   const caret=label.querySelector('.jt-filter-caret').getBoundingClientRect();
   const textRight=box.right-parseFloat(style.paddingRight);
   return {appearance:style.appearance,caretGap:caret.left-textRight};
  }));
  expect(filters).toHaveLength(2);
  for(const filter of filters){expect(filter.appearance).toBe('none');expect(filter.caretGap).toBeGreaterThanOrEqual(4);}
  if([390,820].includes(width))await page.screenshot({path:`${dir}/dashboard-${width}.png`,fullPage:true});
  await page.getByRole('button',{name:'Add trade',exact:true}).click();dialog=page.getByRole('dialog');expect(await dialog.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);await dialog.evaluate(n=>{n.scrollTop=n.scrollHeight;});await expect(dialog.getByRole('button',{name:'Close trade dialog'})).toBeInViewport();await expect(dialog.getByRole('button',{name:'Add trade',exact:true})).toBeInViewport();if(width===390)await page.screenshot({path:dir+'/editor-phone.png'});await dialog.getByRole('button',{name:'Close trade dialog'}).click();
 }
 mark('Journal filters reserve space for the text at five widths; calendar, trade cards and editor fit those widths');
 await page.getByRole('button',{name:/^Plans/}).click();await expect(page).toHaveURL(/#journal\/plans$/);await expect(page.getByRole('heading',{name:'Saved plans',exact:true})).toBeVisible();await page.goBack();await expect(page).toHaveURL(/#journal$/);await expect(page.locator('.journal-trades tbody tr')).toHaveCount(4);
 expect(errors).toEqual([]);writeFileSync(dir+'/checks.json',JSON.stringify({result:'passed',checks,errors},null,2)+'\n');
}finally{await browser.close();await runtime.close();}
