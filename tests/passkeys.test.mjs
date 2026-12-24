import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {launchBrowser} from '../scripts/qa-browser.mjs';
import {passkeys} from '../server/passkeys.mjs';
import {authRequest} from '../src/auth-client.js';

test('client discovers passkeys from the capability header while preserving default password sign-in',async t=>{
  for(const advertised of [false,true]){
    const loggedOut={authenticated:false,configured:true};
    const request=t.mock.method(globalThis,'fetch',async(url,options)=>{
      assert.equal(url,'/api/auth/session');
      assert.equal(options.cache,'no-store');
      return Response.json(loggedOut,{headers:advertised?{'X-Desk-Passkeys':'1'}:{}});
    });
    assert.deepEqual(await authRequest('session'),advertised?{...loggedOut,passkeys:true}:loggedOut);
    request.mock.restore();
  }
});

test('local authenticator, one-time challenge, independent factor, expiry and revocation',async t=>{
  const db=new DatabaseSync(':memory:');
  const browser=await launchBrowser();
  t.after(async()=>{db.close();await browser.close();});
  const page=await browser.newPage();
  await page.route('http://localhost/**',route=>route.fulfill({contentType:'text/html',body:'<h1>Isolated verification</h1>'}));
  await page.goto('http://localhost/');
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',
    hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  let time=10000,signed=0;
  const owner={username:'test',password:'fixture',totp:'fixture'};
  const store={db,now:()=>time,owner:()=>owner,event(){},transaction:fn=>fn(),
    secondFactor:(owner,code)=>code==='valid'?{kind:'totp'}:code==='recovery'?{kind:'recovery'}:null,consumeFactor(){},newSession(){return ++signed;}};
  const keys=passkeys(store,'http://localhost');
  const staleRegistration=await keys.register(owner,'previous');
  await assert.rejects(()=>keys.save({ticket:staleRegistration.ticket},'different',()=>{}));
  assert.equal(keys.list().length,0);
  const register=await keys.register(owner,'session');
  const response=await page.evaluate(async options=>(await navigator.credentials.create({
    publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)
  })).toJSON(),register.options);
  await keys.save({ticket:register.ticket,response},'session',()=>{});
  assert.equal(keys.list().length,1);
  await assert.rejects(()=>keys.save({ticket:register.ticket,response},'session',()=>{}));
  async function read(){
    const {options,ticket}=await keys.start();
    const response=await page.evaluate(async options=>(await navigator.credentials.get({
      publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)
    })).toJSON(),options);
    return {ticket,response,code:'valid'};
  }
  const item=await read();
  assert.equal(await keys.signIn(item),1);
  await assert.rejects(()=>keys.signIn(item));
  const second=await read();await assert.rejects(()=>keys.signIn({...second,code:''}));
  const fallback=await read();await assert.rejects(()=>keys.signIn({...fallback,code:'recovery'}));
  const rotated=await read();
  owner.totp='replacement';
  await assert.rejects(()=>keys.signIn(rotated));
  const stale=await read();time+=120001;await assert.rejects(()=>keys.signIn(stale));
  const last=await read();keys.revoke(keys.list()[0].id);
  await assert.rejects(()=>keys.signIn(last));assert.equal(signed,1);
});
