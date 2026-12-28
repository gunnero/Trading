// Built client + actual push middleware with disposable session, simulated
// PushManager and injected transport. No real device, signing or network push.
import {DatabaseSync} from 'node:sqlite';
import {Readable} from 'node:stream';
import {expect} from '@playwright/test';
import {deskPush} from '../server/desk-push.mjs';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),db=new DatabaseSync(':memory:');
let browser,service;
try{
  let time=Date.now(),fail=false;
  db.exec(`CREATE TABLE sessions(id TEXT PRIMARY KEY,expires INTEGER);
    INSERT INTO sessions VALUES('qa',${time+3600000});
    CREATE TABLE desk_setup_alerts(detail TEXT);
    CREATE TABLE desk_alert_settings(id INTEGER,armed INTEGER,observed INTEGER);
    INSERT INTO desk_alert_settings VALUES(1,NULL,0);`);
  const owner={db,now:()=>time,csrf:()=>process.env.OPENING_BELL_TEST_CSRF,
    profile:row=>({idleExpiresAt:row.expires}),encrypt:value=>value,decrypt:value=>value};
  const hasTopic=[],errors=[],actions=[];
  const config={publicKey:'B'+'A'.repeat(86),privateKey:'unused'};
  service=deskPush(owner,{config,background:false,send:async(_,body,options)=>{
    hasTopic.push(Object.hasOwn(options,'topic'));
    if(fail==='auth')throw {statusCode:403,body:'{"reason":"BadJwtToken","info":"PRIVATE"}'};
    if(fail)throw {statusCode:410};
  }});
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1280,height:820},reducedMotion:'reduce',serviceWorkers:'block'});
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    const device=window.device={permission:'granted',prompts:Number(sessionStorage.prompts||0),removed:0,lost:false,changed:false};
    const sub={options:{applicationServerKey:Uint8Array.of(4,...Array(64).fill(0))},
      unsubscribe:async()=>{device.removed++;device.lost=true;return true;},
      toJSON:()=>({endpoint:'https://web.push.apple.com/opaque-test-endpoint',
        keys:{p256dh:'B'+'A'.repeat(86),auth:(device.changed?'B':'A')+'A'.repeat(21)}})};
    const worker={active:{scriptURL:location.origin+'/desk-worker.js'},
      pushManager:{getSubscription:async()=>device.lost?null:sub,subscribe:async()=>{device.lost=false;return sub;}}};
    Object.defineProperty(window,'Notification',{value:{get permission(){return device.permission;},
      requestPermission:async()=>{sessionStorage.prompts=String(++device.prompts);return device.permission;}}});
    Object.defineProperty(window,'PushManager',{get:()=>device.unsupported?undefined:function(){}});
    Object.defineProperty(navigator,'serviceWorker',{value:{getRegistration:async()=>worker,register:async()=>worker}});
  });
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/alerts/push',async route=>{
    const request=route.request(),raw=request.postDataBuffer();
    if(raw)actions.push(request.postDataJSON().action);
    const req=Object.assign(Readable.from(raw?[raw]:[]),{url:'/api/alerts/push',method:request.method(),
      headers:request.headers(),auth:{session:{id:'qa'}}});
    let status,body;
    await service.middleware(req,{writeHead:code=>{status=code;},end:value=>{body=value;}},()=>{throw Error();});
    await route.fulfill({status,body,contentType:'application/json'});
  });
  await page.goto(runtime.url+'/#overview');
  const bell=page.locator('.desk-inbox-button:visible').first();
  const dialog=page.getByRole('dialog',{name:'Notification center'});
  const button=name=>dialog.getByRole('button',{name,exact:true});
  const panel=dialog.locator('.desk-background-push');
  const open=async()=>{
    await bell.click();
    await dialog.getByText('Manage monitoring and delivery',{exact:true}).click();
  };
  const enable=button('Enable background alerts');
  // Exercise guidance independently of real browser permission or installation.
  await page.setViewportSize({width:320,height:680});
  async function deviceView(agent,standalone,unsupported){
    await page.evaluate(({agent,standalone,unsupported})=>{
      Object.defineProperty(navigator,'userAgent',{configurable:true,value:agent});
      Object.defineProperty(navigator,'standalone',{configurable:true,value:standalone});
      window.device.unsupported=unsupported;
    },{agent,standalone,unsupported});
    await open();
    await expect(panel).toBeVisible();
  }
  const original=await page.evaluate(()=>navigator.userAgent);
  const close=async()=>{await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);};
  await deviceView('iPhone',false,true);
  await expect(panel).toContainText('Add to Home Screen');
  await expect(enable).toHaveCount(0);
  expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await close();
  await deviceView('iPhone',true,true);
  await expect(panel).toContainText('Background push is unavailable here');
  await expect(enable).toHaveCount(0);
  await close();
  await deviceView('iPhone',true,false);
  await expect(panel).toContainText('Home Screen app');
  await expect(panel).not.toContainText('Add to Home Screen');
  await expect(enable).toBeDisabled();
  await close();
  await deviceView('Android',false,true);
  await expect(panel).toContainText('This browser cannot enable');
  await expect(panel).not.toContainText('Home Screen');
  await close();
  expect(await page.evaluate(()=>window.device.prompts)).toBe(0);
  expect(actions).toEqual([]);
  await page.setViewportSize({width:1280,height:820});
  await deviceView(original,false,false);
  await expect(enable).toBeDisabled();
  await expect(panel).toContainText('this session is not enrolled');
  await panel.getByRole('checkbox').check();await enable.click();
  await expect(panel).toContainText('Enrolled ·');
  await page.reload();
  await open();
  await expect(panel).toContainText('Enrolled ·');
  expect(hasTopic).toEqual([]);
  await button('Send test notification').click();
  await expect(panel).toContainText('Push provider accepted');
  await panel.locator('summary').click();
  await expect(panel.getByRole('list')).toContainText('Browser display unconfirmed');
  await button('Send test notification').click();
  await expect(panel).toContainText('Wait one minute');
  expect(hasTopic).toEqual([false]);
  await page.setViewportSize({width:320,height:680});
  expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const schedules=()=>actions.filter(x=>x==='schedule').length;
  const priorSchedules=schedules();
  await page.evaluate(()=>{
    localStorage.setItem('desk.delivery.v1',JSON.stringify({start:'01:00',end:'01:00'}));
    window.device.lost=true;window.dispatchEvent(new Event('focus'));
  });
  await expect(bell).toHaveAttribute('data-warning','true');
  await open();
  await expect(dialog).toContainText('lost its subscription');
  await expect(button('Send test notification')).toBeDisabled();
  await page.evaluate(()=>{window.device.lost=false;window.device.changed=true;document.dispatchEvent(new Event('visibilitychange'));});
  await expect(dialog).toContainText('differs from this session');
  expect(schedules()).toBe(priorSchedules);
  expect(await page.evaluate(()=>window.device.prompts)).toBe(1);
  await page.evaluate(()=>{window.device.changed=false;window.dispatchEvent(new Event('pageshow'));});
  await expect(panel).toContainText('Enrolled ·');
  await expect(bell).toHaveAttribute('data-warning','false');
  await expect.poll(schedules).toBe(priorSchedules+1);
  time+=61000;fail='auth';
  await button('Send test notification').click();
  await panel.locator('summary').click();
  await expect(panel.getByRole('list')).toContainText('Failed · HTTP 403 · BadJwtToken');
  await expect(panel).not.toContainText('PRIVATE');
  await expect(panel).toContainText('Enrolled ·');
  time+=61000;fail=true;
  await button('Send test notification').click();
  await expect(dialog).toContainText('expired this subscription');
  await expect(enable).toBeDisabled();
  expect(hasTopic).toEqual([false,false,false]);
  expect(actions.filter(x=>x==='subscribe')).toHaveLength(1);
  await expect(panel).toContainText('Replace this browser');
  expect(await page.evaluate(()=>window.device.removed)).toBe(0);
  await panel.getByRole('checkbox').check();
  await enable.click();
  await expect(panel).toContainText('Enrolled ·');
  expect(await page.evaluate(()=>window.device.removed)).toBe(1);
  time+=61000;
  await button('Send test in 15 seconds').click();
  await expect(panel).toContainText('Test requested');
  expect(hasTopic).toHaveLength(3);
  await page.evaluate(()=>{window.device.permission='denied';window.dispatchEvent(new Event('focus'));});
  await expect(enable).toBeDisabled();
  await expect(bell).toHaveAttribute('data-warning','true');
  expect(await page.evaluate(()=>window.device.prompts)).toBe(2);
  expect(errors).toEqual([]);
  console.log('PASS',browser.browserType().name(),'Home Screen hints, opt-in, test, history, throttling, 320px, missing/rotated subscription, schedule protection, focus, visibility, return, expiry without re-enrollment');
}finally{await browser?.close();service?.close();db.close();await runtime.close();}
