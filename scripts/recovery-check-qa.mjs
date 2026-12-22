import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:390,height:870}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await mockMarket(page);await mockBriefing(page);
  const endpoint=runtime.url+'/api/owner-controls';
  const receipt={backupVerifiedAtRelease:true,release:'0123456789ab',
    checkedAt:'2026-01-14T16:02:00.000Z',backupAt:'2026-01-14T16:01:01.000Z'};
  const post=action=>testFetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action)});
  expect((await post({type:'receipts',items:[{...receipt,unsupported:'reject this file'}]})).status).toBe(400);
  await page.goto(runtime.url+'/#settings/workspace');
  const panel=page.getByRole('region',{name:'Backup and recovery'});
  await panel.getByText('Managed release backups',{exact:false}).click();
  const upload=panel.getByLabel('Import release receipts');
  const file=value=>({name:'receipts.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  await upload.setInputFiles(file([{...receipt,unsupported:true}]));
  await expect(panel.getByRole('alert')).toContainText('Choose a release receipt');
  await upload.setInputFiles(file([receipt,receipt]));
  await expect(panel).toContainText('Release 0123456789ab');
  await panel.getByText('Verify workspace copy',{exact:true}).click();
  await expect(panel.getByRole('status')).toContainText('Copy verified');
  await expect(panel.getByRole('status')).toContainText('5 databases');
  expect((await post({type:'check'})).status).toBe(429);
  await page.reload();
  await expect(panel.getByRole('status')).toContainText('Copy verified');
  await expect(panel).toContainText('1 imported receipt');
  await panel.getByText('Managed release backups',{exact:false}).click();
  await panel.getByText('Coverage and recent checks',{exact:true}).click();
  for(const width of [320,390,768,1280]){
    await page.setViewportSize({width,height:800});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
  console.log('PASS private backup receipt validation, merge, persistence, copy rehearsal, throttling and expanded layouts');
}finally{await browser.close();await runtime.close();}
