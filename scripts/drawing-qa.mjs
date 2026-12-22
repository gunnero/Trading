import {testFetch as fetch} from '../tests/fixtures/auth.mjs';
if(!process.env.OPENING_BELL_TEST_URL)throw new Error('Use the isolated QA runner.');
import {chromium,expect} from '@playwright/test';
import {existsSync,writeFileSync} from 'node:fs';
import {mockMarket,indicatorFixture} from '../tests/fixtures/market.mjs';
const launch={headless:true},exe='/home/gunner/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome',libs='/home/gunner/.cache/mediahub/browser-libs/root/usr/lib/x86_64-linux-gnu';
if(existsSync(exe))launch.executablePath=exe;if(existsSync(libs))launch.env={...process.env,LD_LIBRARY_PATH:libs};
const browser=await chromium.launch(launch),page=await browser.newPage({viewport:{width:1488,height:1100},reducedMotion:'reduce'}),base=process.env.OPENING_BELL_TEST_URL;
const errors=[],checks=[],before=await(await fetch(base+'/api/workspace')).json();page.on('pageerror',e=>errors.push(e.message));
const mark=s=>{checks.push(s);console.log('PASS '+s);};
const saved=async()=>await(await fetch(base+'/api/workspace')).json();
const items=async scope=>(await saved()).data.chartDrawings?.[scope]||[];
async function setup(p){await mockMarket(p);const fixtures=new Map();await p.route('**/api/market/chart?*',route=>{const u=new URL(route.request().url()),key=u.searchParams.get('symbol'),frame=u.searchParams.get('interval');if(key==='US2Y')return route.fallback();const id=key+frame;if(!fixtures.has(id))fixtures.set(id,indicatorFixture(key,frame));return route.fulfill({json:fixtures.get(id)});});}
async function point(region,x,y){const chart=region.locator('.price-chart');await chart.scrollIntoViewIfNeeded();const b=await chart.boundingBox();return {x:b.x+10+(b.width-78)*x,y:b.y+5+(b.height-73)*y};}
async function plot(region,x,y){const p=await point(region,x,y);await page.mouse.click(p.x,p.y);}
async function openPanel(region,name){const button=region.getByRole('button',{name,exact:true});if(await button.getAttribute('aria-expanded')!=='true')await button.click();}
async function draw(region,name,points){await openPanel(region,'Drawing tools');await region.getByRole('button',{name,exact:true}).click();for(const p of points)await plot(region,...p);}
const shapes=region=>region.locator('.drawing-shape');
try{
 await setup(page);await page.goto(base);const main=page.getByRole('region',{name:'QQQ chart',exact:true}),chart=main.locator('.price-chart');
 await expect(main.getByRole('button',{name:'Drawing tools',exact:true})).toBeVisible();await expect(main.locator('.drawing-overlay')).toHaveCount(1);expect((await saved()).revision).toBe(before.revision);mark('Reading charts makes no workspace writes');
 await openPanel(main,'Drawing tools');
 for(const variant of ['fib','channel','measure','arrow','position']){
   await main.getByLabel('Advanced drawing tool',{exact:true}).selectOption(variant);
   await plot(main,.2,.4);await plot(main,.7,.53);
   await expect(main.locator('[data-drawing-type='+variant+']')).toHaveCount(1);
   await main.getByRole('button',{name:'Undo drawing',exact:true}).click();
   await expect(shapes(main)).toHaveCount(0);
 }
 mark('All five advanced tools support two-point placement and undo');
 await draw(main,'Horizontal level',[[.2,.25]]);await expect(shapes(main)).toHaveCount(1);await main.getByRole('spinbutton',{name:'Drawing level price'}).fill('712.25');await main.getByRole('spinbutton',{name:'Drawing level price'}).press('Enter');await expect.poll(async()=>(await items('QQQ|4h'))[0]?.points[0].price).toBe(712.25);
 await main.getByLabel('Drawing group',{exact:true}).selectOption('1');
 await main.getByRole('button',{name:'Lock drawing',exact:true}).click();
 await expect(main.getByRole('button',{name:'Delete selected drawing'})).toBeDisabled();
 await chart.focus();await page.keyboard.press('Delete');await expect(shapes(main)).toHaveCount(1);
 await main.getByLabel('Copy drawing to timeframe').selectOption('30m');
 await expect.poll(async()=>(await items('QQQ|30m'))[0]?.points[0]?.price).toBe(712.25);
 await main.getByRole('button',{name:'Unlock drawing'}).click();
 await main.getByRole('button',{name:'Duplicate drawing'}).click();
 await expect(shapes(main)).toHaveCount(2);
 await main.getByRole('button',{name:'Delete selected drawing'}).click();
 await expect(shapes(main)).toHaveCount(1);
 mark('Lock blocks deletion, copies retain anchors and can be edited independently');
 await draw(main,'Trend line',[[.22,.7],[.55,.42]]);await expect(shapes(main)).toHaveCount(2);
 await draw(main,'Rectangle',[[.32,.3],[.6,.52]]);await expect(shapes(main)).toHaveCount(3);
 await draw(main,'Text note',[[.2,.13]]);await main.getByRole('textbox',{name:'Drawing note text'}).fill('Wait for the retest');await main.getByRole('textbox',{name:'Drawing note text'}).press('Enter');await main.getByRole('textbox',{name:'Drawing note text'}).fill('Discard this edit');await main.getByRole('textbox',{name:'Drawing note text'}).press('Escape');await expect(main.getByRole('textbox',{name:'Drawing note text'})).toHaveValue('Wait for the retest');
 await expect(shapes(main)).toHaveCount(4);await expect.poll(async()=>(await items('QQQ|4h')).length).toBe(4);expect((await items('QQQ|4h'))[3].text).toBe('Wait for the retest');
 expect(await chart.getAttribute('data-price-scale')).toBe('auto');expect(await chart.getAttribute('data-view-start')).toBe('0.00');mark('Four tools place saved annotations without panning either chart axis');
 const original=await items('QQQ|4h'),trendId=original[1].id;
 await main.getByRole('combobox',{name:'Select drawing',exact:true}).selectOption(trendId);await main.getByRole('combobox',{name:'Drawing color',exact:true}).selectOption('#73b8ff');
 const trend=main.locator(`[data-drawing-id="${trendId}"]`),handle=trend.locator('[data-handle="1"]');await handle.scrollIntoViewIfNeeded();let b=await handle.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2+25,b.y+b.height/2-20,{steps:6});await page.mouse.up();
 await expect.poll(async()=>(await items('QQQ|4h'))[1].points[1].price).not.toBe(original[1].points[1].price);expect((await items('QQQ|4h'))[1].points[0]).toEqual(original[1].points[0]);expect((await items('QQQ|4h'))[1].color).toBe('#73b8ff');expect(await chart.getAttribute('data-price-scale')).toBe('auto');mark('Handles resize a trend line and color changes only the selected drawing');
 const beforeMove=await items('QQQ|4h'),h=main.locator('[data-drawing-type="horizontal"] line').first(),hp=await h.evaluate(el=>({x:+el.getAttribute('x1')+70,y:+el.getAttribute('y1')})),box=await chart.boundingBox();
 await page.mouse.move(box.x+hp.x,box.y+hp.y);await page.mouse.down();await page.mouse.move(box.x+hp.x,box.y+hp.y+25,{steps:6});await page.mouse.up();await expect.poll(async()=>(await items('QQQ|4h'))[0].points[0].price).not.toBe(beforeMove[0].points[0].price);
 await main.getByRole('button',{name:'Undo drawing',exact:true}).click();await expect.poll(async()=>(await items('QQQ|4h'))[0].points[0].price).toBe(beforeMove[0].points[0].price);await main.getByRole('button',{name:'Redo drawing',exact:true}).click();await expect.poll(async()=>(await items('QQQ|4h'))[0].points[0].price).not.toBe(beforeMove[0].points[0].price);
 await main.getByRole('button',{name:'Hide drawings',exact:true}).click();await expect(shapes(main)).toHaveCount(0);await main.getByRole('button',{name:'Show drawings',exact:true}).click();await expect(shapes(main)).toHaveCount(4);mark('Move, undo, redo and hide/show work without modifying imported zones');
 const stored=await items('QQQ|4h'),yBefore=+await h.getAttribute('y1');await openPanel(main,'Chart navigation');await main.getByRole('button',{name:'Zoom in',exact:true}).click();await expect(chart).not.toHaveAttribute('data-view-start','0.00');await chart.focus();await page.keyboard.press('ArrowUp');await expect(chart).toHaveAttribute('data-price-scale','manual');await expect.poll(async()=>+await h.getAttribute('y1')).not.toBe(yBefore);expect(await items('QQQ|4h')).toEqual(stored);
 await main.getByRole('button',{name:'Reset view',exact:true}).click();await expect(chart).toHaveAttribute('data-price-scale','auto');await expect(shapes(main)).toHaveCount(4);await main.screenshot({path:'docs/qa/drawing-tools-desktop.png'});mark('Drawings follow zoom, price panning and reset while preserving stored anchors');
 await openPanel(main,'Drawing tools');await main.getByRole('button',{name:'Trend line',exact:true}).click();await plot(main,.2,.6);await chart.focus();await page.keyboard.press('Escape');await expect(shapes(main)).toHaveCount(4);expect(await items('QQQ|4h')).toEqual(stored);
 await main.getByRole('button',{name:'2m',exact:true}).click();await expect(shapes(main)).toHaveCount(0);await main.getByRole('button',{name:'4h',exact:true}).click();await expect(shapes(main)).toHaveCount(4);await expect.poll(async()=>(await saved()).data.preferences.timeframe).toBe('4h');await page.reload();await expect(shapes(main)).toHaveCount(4);expect(await items('QQQ|4h')).toEqual(stored);mark('Esc cancels unfinished drawings; interval switching and reload restore the correct drawings');
 await page.getByRole('combobox',{name:'Market group',exact:true}).selectOption('futures');await page.getByRole('button',{name:'Open NQ chart',exact:true}).click();const dialog=page.getByRole('dialog');await expect(shapes(dialog)).toHaveCount(0);await draw(dialog,'Horizontal level',[[.4,.4]]);await expect.poll(async()=>(await items('NQ|4h')).length).toBe(1);await dialog.locator('.price-chart').focus();await page.keyboard.press('Escape');await expect(dialog).toBeVisible();await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(shapes(main)).toHaveCount(4);
 await page.getByRole('button',{name:'NVDA',exact:true}).click();await openPanel(dialog,'Drawing tools');await expect(dialog.getByRole('button',{name:'Rectangle',exact:true})).toBeVisible();await draw(dialog,'Rectangle',[[.3,.3],[.5,.5]]);await expect.poll(async()=>(await items('NASDAQ:NVDA|4h')).length).toBe(1);await dialog.getByRole('button',{name:'Close dialog',exact:true}).click();mark('Context and company charts use separate listing scopes; Escape deselects before closing');
 await openPanel(main,'Drawing tools');await main.getByRole('button',{name:'Clear drawings',exact:true}).click();await main.getByRole('button',{name:'Cancel',exact:true}).click();await expect(shapes(main)).toHaveCount(4);await openPanel(main,'Drawing tools');await main.getByRole('button',{name:'Clear drawings',exact:true}).click();await main.getByRole('dialog',{name:'Clear drawings?'}).getByRole('button',{name:'Clear drawings',exact:true}).click();await expect(shapes(main)).toHaveCount(0);await main.getByRole('button',{name:'Undo',exact:true}).click();await expect(shapes(main)).toHaveCount(4);
 await main.getByRole('combobox',{name:'Select drawing',exact:true}).selectOption(trendId);await chart.focus();await page.keyboard.press('Delete');await expect(shapes(main)).toHaveCount(3);await page.keyboard.press('Control+z');await expect(shapes(main)).toHaveCount(4);await expect.poll(async()=>(await items('QQQ|4h')).length).toBe(4);mark('Clear requires confirmation and is undoable; keyboard Delete and Ctrl+Z work');
 await expect(page.locator('.workspace-save-status')).toContainText('Workspace saved');const mobileContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),mobile=await mobileContext.newPage();mobile.on('pageerror',e=>errors.push(e.message));await setup(mobile);await mobile.goto(base);await mobile.getByRole('combobox',{name:'Market group',exact:true}).selectOption('futures');await mobile.getByRole('button',{name:'Open ES chart',exact:true}).click();const md=mobile.getByRole('dialog');
 await md.getByRole('button',{name:'Drawing tools',exact:true}).tap();await md.getByRole('button',{name:'Trend line',exact:true}).tap();const mc=md.locator('.price-chart');await mc.scrollIntoViewIfNeeded();const mb=await mc.boundingBox();await mobile.touchscreen.tap(mb.x+50,mb.y+140);await mobile.touchscreen.tap(mb.x+130,mb.y+75);await expect(shapes(md)).toHaveCount(1);await md.screenshot({path:'docs/qa/drawing-tools-mobile.png'});await expect(mobile.locator('.workspace-save-status')).toContainText('Workspace saved');await expect.poll(async()=>(await items('ES|4h')).length).toBe(1);expect(await md.evaluate(d=>d.scrollWidth>d.clientWidth+1)).toBe(false);await mobileContext.close();mark('Touch taps create a trend line on mobile without horizontal overflow');
 const after=await saved();expect(after.data.levelText).toBe(before.data.levelText);expect(after.data.watchText).toBe(before.data.watchText);expect(after.data.plans).toEqual(before.data.plans);expect(after.data.preferences).toEqual(before.data.preferences);expect(errors).toEqual([]);writeFileSync('docs/qa/drawing-checks.json',JSON.stringify({result:'passed',checks,errors},null,2)+'\n');
}catch(error){await page.screenshot({path:'docs/qa/drawing-failure.png',fullPage:true});throw error;}finally{await browser.close();}
