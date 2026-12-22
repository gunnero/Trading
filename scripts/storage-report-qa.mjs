import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {openAuthStore} from '../server/auth.mjs';
import {createDeskMemory} from '../server/desk-memory.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const account=openAuthStore({directory:runtime.directory});
  const memory=createDeskMemory(account.db,()=>Date.now()-45*86400000);
  const item=memory.append(null,{question:'Archive test',data:{sources:[]}});
  account.close();
  const page=await browser.newPage({viewport:{width:1280,height:840}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await mockMarket(page);
  await mockBriefing(page);
  const endpoint=runtime.url+'/api/owner-controls';
  const details=async()=>await (await testFetch(endpoint)).json();
  await page.goto(runtime.url+'/#settings/workspace');
  const storage=page.getByRole('region',{name:'Storage dashboard'});
  await expect(storage).toContainText('1 of 50 chat slots used');
  await expect(storage).toContainText('Execution quote cache');
  await expect(storage).not.toContainText('Archive test');
  await page.getByText('History preferences',{exact:true}).click();
  for(const [name,value] of [['Auto-archive inactive chats','30'],['Review inactive chats after','30'],['New execution quote recordings','3']]){
    const selector=page.getByLabel(name,{exact:true});
    await selector.selectOption(value);
    await expect(selector).toBeEnabled();
    await expect(selector).toHaveValue(value);
  }
  for(const width of [1280,820,390,320]){
    await page.setViewportSize({width,height:840});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  }
  await page.close();
  await runtime.stop();
  await runtime.start();
  const report=await details();
  expect(report.privacy).toMatchObject({archiveDays:30,reviewDays:30,quoteDays:3});
  expect(report.storage.incomplete).toBe(false);
  expect(report.storage.chats).toBe(1);
  expect(Object.values(report.storage).every(x=>['boolean','number'].includes(typeof x))).toBeTruthy();
  const ask=await browser.newPage({viewport:{width:1440,height:900}});
  ask.on('pageerror',err=>errors.push(err.message));
  await mockMarket(ask);
  await mockBriefing(ask);
  await ask.goto(runtime.url+'/#ask');
  await ask.getByRole('button',{name:'Manage chats'}).click();
  const modal=ask.getByRole('dialog');
  await modal.getByRole('checkbox',{name:/Due for review/}).check();
  await expect(modal).toContainText('Archive test');
  await expect(modal).toContainText('Due for review · Archived');
  let confirmed=false;
  ask.once('dialog',async d=>{confirmed=d.type()==='confirm';await d.dismiss();});
  await modal.getByRole('button',{name:'Delete chat'}).click();
  expect(confirmed).toBe(true);
  const saved=await (await testFetch(runtime.url+'/api/desk/chat?id='+item.id)).json();
  expect(saved.chat.turns).toEqual(item.turns);
  expect(errors).toEqual([]);
  console.log('PASS measured storage, retention settings after restart, mobile widths and safe review of archived chats');
}finally{await browser.close();await runtime.close();}
