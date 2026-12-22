import {expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const endpoint=runtime.url+'/api/owner-controls';
  const action={method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'invalid'},body:JSON.stringify({type:'archive'})};
  expect([401,403]).toContain((await fetch(endpoint,action)).status);
  expect((await testFetch(endpoint,action)).status).toBe(403);
  const page=await browser.newPage({viewport:{width:390,height:820}});
  await mockMarket(page);await mockBriefing(page);
  await page.goto(runtime.url+'/#settings/workspace');
  await page.getByText('Workspace archive with attachments').click();
  await page.evaluate(()=>localStorage.setItem('trading-desk.compact.v1','"compact"'));
  page.once('dialog',box=>box.accept());
  const downloading=page.waitForEvent('download',{timeout:10000});
  await page.getByRole('button',{name:'Download workspace archive'}).click();
  const file=await (await downloading).path();
  const list=execFileSync('tar',['-tf',file],{encoding:'utf8'}).split('\n');
  for(const name of ['workspace.json','manifest.json','browser-preferences.json','ibkr_journal-00001.json'])expect(list).toContain(name);
  const read=name=>JSON.parse(execFileSync('tar',['-xOf',file,name],{encoding:'utf8'}));
  expect(read('browser-preferences.json')['trading-desk.compact.v1']).toBe('"compact"');
  expect(read('manifest.json').completedAt).toBeTruthy();
  expect(Object.keys(read('ibkr_journal-00001.json')[0])).toEqual(['fills','notes','revision']);
  console.log('PASS anonymous and CSRF denial, private archive download, tar extraction, browser preferences and field boundaries');
}finally{await browser.close();await runtime.close();}
