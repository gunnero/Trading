import {expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAuthStore} from '../server/auth.mjs';
import {createDeskAlerts} from '../server/desk-alerts.mjs';
import {history,scanWorkspace,start,day} from '../tests/fixtures/strategy.mjs';

const runtime=await testRuntime(), dir='docs/qa/strategy';
mkdirSync(dir,{recursive:true});
let browser;
try {
  const url=runtime.url+'/api/desk/strategy';
  expect((await fetch(url)).status).toBe(401);
  expect((await fetch(runtime.url+'/api/workspace/level-evidence?day='+day)).status).toBe(401);
  expect((await testFetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'bad'},body:'{}'})).status).toBe(403);
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1440,height:1040}});
  const errors=[],orders=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(request.url().includes('/trading/')||request.url().includes('trading212.com'))orders.push(request.url());});
  await mockMarket(page);
  await mockBriefing(page);
  await page.goto(runtime.url+'/#journal/strategy');
  await expect(page.getByText('No setups recorded yet')).toBeVisible();
  await page.getByText('Paper trading',{exact:false}).first().click();
  await page.getByLabel('Automatically simulate').check();
  await page.getByLabel('I reviewed the limits').check();
  await page.getByRole('button',{name:'Save paper settings'}).click();
  await expect(page.getByText('Paper settings saved.')).toBeVisible();
  expect((await (await testFetch(url)).json()).settings.enabled).toBe(true);
  await page.getByRole('button',{name:'Enable monitoring'}).click();
  await expect(page.getByRole('button',{name:'Pause monitoring'})).toBeVisible();
  const auth=openAuthStore({directory:runtime.directory});
  let count=0;
  const monitor=createDeskAlerts({db:auth.db,workspace:scanWorkspace,now:()=>1000*(start+count*120+5),
    market:{setupHistory:async symbol=>history(symbol,count,{conflict:symbol==='SPY'})}});
  try{
    monitor.change({action:'disable'});
    monitor.change({action:'enable'});
    monitor.strategy.change({action:'settings',settings:monitor.strategy.read().settings,confirmed:true});
    for(count of [3,4,7,10])await monitor.tick();
  }finally{monitor.close();auth.close();}
  await page.reload();
  await expect(page.locator('.strategy-row')).toHaveCount(2);
  await page.getByLabel('Group by').selectOption('checks');
  await expect(page.locator('.strategy-group')).toHaveCount(2);
  await page.getByLabel('Filter by listing').selectOption('QQQ');
  await expect(page.locator('.strategy-row')).toHaveCount(1);
  await page.locator('.strategy-row summary').click();
  await expect(page.locator('.strategy-row')).toContainText('simulated net');
  await page.getByRole('combobox',{name:'Decision',exact:true}).selectOption('skip');
  await page.getByLabel('Why did you make this decision?').fill('Fixture only');
  await page.getByRole('button',{name:'Save decision'}).click();
  await expect(page.getByText('Decision saved.')).toBeVisible();
  await page.reload();
  await page.getByLabel('Filter by setup').selectOption('skip');
  await page.locator('.strategy-row summary').click();
  await expect(page.getByLabel('Why did you make this decision?')).toHaveValue('Fixture only');
  await page.getByLabel('Filter by setup').selectOption('');
  await page.getByText('Paper trading',{exact:false}).first().click();
  await expect(page.getByLabel('Automatically simulate')).toBeChecked();
  for(const [width,theme] of [[1440,'light'],[820,'dark'],[390,'light'],[320,'dark']]){
    await page.setViewportSize({width,height:960});
    await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:dir+'/'+width+'.png',fullPage:true});
  }
  await page.getByRole('button',{name:'Pause monitoring'}).click();
  await expect(page.getByRole('button',{name:'Enable monitoring'})).toBeVisible();
  await page.goto(runtime.url+'/#ask');
  await page.getByRole('button',{name:'Compare SPY and QQQ strategy performance'}).click();
  await page.getByRole('button',{name:'Ask',exact:true}).click();
  await expect(page.getByText('Private lookup',{exact:true})).toBeVisible();
  await expect(page.locator('.desk-chat-reply')).toContainText('2 observations');
  expect(errors).toEqual([]);expect(orders).toEqual([]);
  console.log('PASS private strategy evidence, simulated execution, decision persistence, coaching, responsive layout and no broker requests');
}finally{await browser?.close();await runtime.close();}
