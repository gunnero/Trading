import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {openAuthStore} from '../server/auth.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const account=openAuthStore({directory:runtime.directory});
  const second=account.newSession();
  account.close();
  const endpoint=runtime.url+'/api/owner-controls';
  expect((await fetch(endpoint)).status).toBe(401);
  const post=(action,headers={})=>testFetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(action)});
  const {sessions}=await (await testFetch(endpoint)).json();
  expect(sessions.length).toBe(2);
  expect(JSON.stringify(sessions)).not.toContain(second.row.id);
  const action={type:'revoke',ref:sessions.find(s=>!s.current).ref};
  expect((await post(action,{'X-CSRF-Token':'invalid'})).status).toBe(403);
  expect((await post(action)).status).toBe(200);
  expect((await fetch(endpoint,{headers:{Cookie:'ob_local_session='+second.token}})).status).toBe(401);
  const result=await (await post({type:'export'})).json();
  expect(result.workspace.data.preferences).toBeTruthy();
  expect(result.chats).toEqual([]);
  expect(JSON.stringify(result)).not.toContain(second.row.id);
  const page=await browser.newPage({viewport:{width:1280,height:840}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await mockMarket(page);await mockBriefing(page);
  await page.goto(runtime.url+'/#settings/account');
  const block=page.getByLabel('Block new OpenAI',{exact:false});
  await block.click();await expect(block).toBeChecked();
  await expect(block).toBeEnabled();
  await page.reload();
  await expect(block).toBeChecked();
  await page.getByLabel('Find settings').fill('backup');
  await page.locator('.settings-find').getByRole('link',{name:'Workspace',exact:true}).click();
  await page.getByText('Verify workspace copy',{exact:true}).click();
  await expect(page.locator('.owner-controls')).toContainText('Copy verified');
  await page.getByText('History preferences',{exact:true}).click();
  await page.getByLabel('Chain observations',{exact:true}).selectOption('0');
  await expect(page.getByLabel('Chain observations',{exact:true})).toHaveValue('0');
  const stored=await (await testFetch(endpoint)).json();
  expect(stored.privacy.block).toBe(true);
  expect(stored.privacy.days).toBe(0);
  for(const width of [1280,820,390,320]){
    await page.setViewportSize({width,height:820});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
  console.log('PASS session revocation, CSRF, private export, external AI block, settings search, isolated workspace check and phone widths');
}finally{await browser.close();await runtime.close();}
