import {expect,webkit,firefox} from '@playwright/test';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(),isolation=await mkdtemp(join(tmpdir(),'desk-rehearsal-'));
let browser;
try{
  browser=process.env.DESK_ENGINE==='webkit'?await webkit.launch({executablePath:process.env.DESK_WEBKIT}):
    process.env.DESK_ENGINE==='firefox'?await firefox.launch({executablePath:process.env.DESK_FIREFOX}):await launchBrowser();
  const page=await browser.newPage({viewport:{width:1330,height:820},reducedMotion:'reduce'});
  const errors=[],orders=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{
    if(r.method()!=='GET'&&/portfolio.*(order|trade)/.test(r.url()))orders.push(r.method());
  });
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    return route.fulfill({json:sampleChain(p.get('symbol'),p.get('expiry')||undefined,openAt,1,+p.get('center'))});
  });
  await page.goto(runtime.url+'/#overview');
  await expect(page.getByRole('region',{name:'Session summary'})).toBeVisible();
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  const rail=page.locator('.desk-rail');
  const options=rail.getByRole('button',{name:'Options Chain',exact:true});
  await options.focus();await page.keyboard.press('Enter');
  await button(/QQQ 612 Call|SPY 703 Call/).first().click();
  await button('Ask about this contract').click();
  await expect(page.locator('#desk-question')).toHaveValue(/Review/);
  const ai=page.getByLabel('Use OpenAI');
  if(await ai.count())await expect(ai).not.toBeChecked();
  await page.locator('#desk-question').fill('Show my saved QQQ levels');
  await button('Ask').click();
  await expect(page.locator('.desk-chat-turn').first()).toBeVisible();
  await rail.getByRole('button',{name:'Journal',exact:true}).click();
  await button('Reports').click();
  const center=page.getByRole('dialog',{name:'Journal center'});
  async function note(){
    await button('Journal center').click();
    await center.locator('summary').filter({hasText:'Skipped setups'}).click();
    return center.locator('textarea').first();
  }
  const text=await note();
  await text.fill('Isolated review');
  await center.getByText('Save note',{exact:true}).first().click();
  await expect(center.getByText('Saved',{exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto(runtime.url+'/#settings/workspace');
  await page.getByText('Daily workflow',{exact:true}).click();
  await expect(page.getByRole('link',{name:'Prepare the session'})).toBeVisible();
  await page.goto('about:blank');
  // Only the disposable fixture is ever stopped or replaced. Restore from a
  // second complete copy while leaving the original in the test directory.
  await runtime.stop();
  const {rename}=await import('node:fs/promises');
  const original=join(isolation,'original');
  await rename(runtime.directory,original);
  await cp(original,runtime.directory,{recursive:true});
  await runtime.start();
  await page.goto(runtime.url+'/#journal/reports');
  await expect(await note()).toHaveValue('Isolated review');
  const chats=await page.evaluate(async()=>await(await fetch('/api/desk/chats')).json());
  expect(chats.chats.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);expect(orders).toEqual([]);
  console.log('PASS',browser.browserType().name(),browser.version(),'Overview, keyboard navigation, contract, local Ask, journal, guide, fixture recovery, zero order writes');
}finally{
  await browser?.close();
  await runtime.close();
  await rm(isolation,{recursive:true,force:true});
}
