import {test} from 'node:test';
import {randomBytes} from 'node:crypto';
import {generateRequestDetails,generateVAPIDKeys} from 'web-push';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Readable} from 'node:stream';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {deskPush,pushConfig,cleanSubscription,deviceSchedule,quietAt} from '../server/desk-push.mjs';

// Deliberately unusable placeholders. No real keys, signing or provider calls.
const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/opaque-example-fixture',
  keys:{p256dh:'B'+'A'.repeat(86),auth:'A'.repeat(22)}};
const schedule={start:'22:00',end:'07:00',zone:'Europe/Skopje',muteUntil:0,foreground:false};
const enroll={action:'subscribe',consent:true,schedule,subscription};
const config={publicKey:'fixture',privateKey:'unusable'};
const path='/api/alerts/push';

function fixture(t,{enabled=true,send=async()=>{}}={}){
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE sessions(id TEXT PRIMARY KEY,expires INTEGER,active INTEGER);'+
    'CREATE TABLE desk_setup_alerts(detail TEXT);CREATE TABLE desk_alert_settings(id INTEGER,armed INTEGER,observed INTEGER);');
  let clock=Date.parse('2026-12-10T15:00:00Z');
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('test',clock+86400000,clock);
  db.prepare('INSERT INTO desk_alert_settings VALUES(1,?,0)').run(clock-60000);
  const calls=[],vault=new Map();
  const owner={db,now:()=>clock,csrf:()=> 'test-token',profile:row=>({idleExpiresAt:row.active+3600000}),
    encrypt:(value,aad)=>{const label='opaque-'+vault.size;vault.set(aad+label,value);return label;},
    decrypt:(label,aad)=>vault.get(aad+label)};
  const open=()=>deskPush(owner,{background:false,config:enabled?config:null,send:async(...args)=>{calls.push(args);return send(...args);}});
  let service=open();
  t.after(()=>{service.close();db.close();});
  async function request(method='GET',data,extra={}){
    const req=Object.assign(Readable.from(data?[Buffer.from(JSON.stringify(data))]:[]),{
      method,url:path,auth:{session:{id:'test'}},headers:{'content-type':'application/json','x-csrf-token':'test-token'},
    },extra);
    let code,body;
    await service.middleware(req,{writeHead:value=>{code=value;},end:text=>{body=JSON.parse(text);}},assert.fail);
    return {code,body};
  }
  function alert(age=0){
    db.prepare('INSERT INTO desk_setup_alerts VALUES(?)').run(JSON.stringify({
      symbol:'NEVER_INCLUDE',confirmedAt:new Date(clock-age).toISOString(),price:12345}));
  }
  return {db,calls,request,alert,advance:ms=>{clock+=ms;},tick:()=>service.tick(),restart(){service.close();service=open();}};
}

test('default off, explicit device opt-in and authenticated CSRF protected controls',async t=>{
  assert.equal(pushConfig(true,{}),null);
  assert.equal(pushConfig(false,{OPENING_BELL_WEB_PUSH:'1'}),null);
  const off=fixture(t,{enabled:false});
  assert.deepEqual(await off.request(),{code:200,body:{available:false,active:false}});
  assert.equal((await off.request('POST',enroll)).code,503);
  assert.equal(off.db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='desk_push_devices'").get().n,0);
  const f=fixture(t);
  assert.equal((await f.request('GET',null,{auth:null})).code,401);
  assert.equal((await f.request('POST',enroll,{headers:{}})).code,403);
  assert.equal((await f.request('POST',{...enroll,consent:false})).code,400);
  assert.equal((await f.request('POST',{...enroll,padding:'x'.repeat(8200)})).code,400);
  assert.equal((await f.request('POST',{...enroll,schedule:{...schedule,zone:'none'}})).code,400);
  const result=await f.request('POST',enroll);
  assert.equal(result.code,200);
  assert.equal(result.body.active,true);
  assert.doesNotMatch(JSON.stringify(result.body),/endpoint|privateKey|opaque|unusable/);
  assert.equal(f.db.prepare('SELECT envelope FROM desk_push_devices').get().envelope,'opaque-0');
  assert.equal((await f.request('DELETE',null,{headers:{}})).code,403);
  assert.equal((await f.request('DELETE')).body.active,false);
});

test('only exact trusted browser endpoints and bounded subscription shapes are accepted',()=>{
  const endpoint=subscription.endpoint;
  for(const value of [endpoint,'https://updates.push.services.mozilla.com/wpush/v2/opaque-example-fixture',
    'https://web.push.apple.com/opaque-example-fixture']){
    assert.equal(cleanSubscription({...subscription,endpoint:value}).endpoint,value);
  }
  for(const value of [endpoint+'?bad',endpoint+'#fragment',endpoint.replace('https:','http:'),endpoint.replace('fcm.','fake@fcm.'),
      endpoint.replace('.com','.com.bad'),endpoint.replace('.com','.com:4000'),endpoint.replace('send','other'),'https://localhost/']){
    assert.equal(cleanSubscription({...subscription,endpoint:value}),null);
  }
  assert.equal(cleanSubscription({...subscription,keys:{auth:'invalid'}}),null);
});

test('one generic signal per new batch, durable cursor, no backlog and short display window',async t=>{
  const f=fixture(t);
  f.alert();
  await f.request('POST',enroll);
  await f.tick();
  assert.equal(f.calls.length,0);
  f.advance(1000);f.alert();f.alert();
  await Promise.all([f.tick(),f.tick()]);
  f.restart();
  await f.tick();
  assert.equal(f.calls.length,1);
  const [device,payload,options]=f.calls[0];
  assert.deepEqual(device,subscription);
  assert.match(JSON.parse(payload).attempt,/^[a-f0-9-]{36}$/);
  assert.deepEqual(Object.keys(JSON.parse(payload)),['attempt']);
  assert.equal(options.TTL,25);
  assert.equal(options.topic,'desk-alerts');
  assert.equal((await f.request('GET',null,{url:path+'/display'})).body.show,true);
  f.advance(31000);
  assert.equal((await f.request('GET',null,{url:path+'/display'})).body.show,false);
  f.db.exec('UPDATE desk_alert_settings SET armed=NULL');
  f.alert();await f.tick();
  assert.equal(f.calls.length,1);
});

test('quiet periods, partial schedules and temporary mutes suppress delivery without later replay',async t=>{
  assert.ok(quietAt(deviceSchedule(schedule),Date.parse('2026-06-15T20:00Z')));
  assert.ok(!quietAt(deviceSchedule(schedule),Date.parse('2026-12-15T20:00Z')));
  assert.ok(quietAt({...schedule,end:''},Date.parse('2026-12-15T20:00Z')));
  const f=fixture(t);
  await f.request('POST',enroll);
  const silence={...schedule,muteUntil:Date.parse('2026-12-10T15:01:00Z')};
  assert.equal((await f.request('POST',{action:'schedule',schedule:silence})).code,200);
  f.advance(5000);f.alert();await f.tick();
  f.advance(60000);await f.tick();
  assert.equal(f.calls.length,0);
  f.alert();await f.tick();
  assert.equal(f.calls.length,1);
  await f.request('POST',{action:'schedule',schedule:{...schedule,start:'12:00'}});
  assert.equal((await f.request('GET',null,{url:path+'/display'})).body.show,false);
});

test('display checks the actual notification even if newer alerts were skipped during cooldown',async t=>{
  const f=fixture(t);
  await f.request('POST',enroll);
  const display=async()=>(await f.request('GET',null,{url:path+'/display'})).body.show;
  f.advance(1000);f.alert();
  f.db.exec("INSERT INTO desk_setup_alerts VALUES('bad json'),('null')");
  await f.tick();
  assert.equal(f.calls.length,1);
  assert.equal(await display(),true);
  f.advance(1000);f.alert();await f.tick();
  f.db.exec('UPDATE desk_alert_settings SET observed=1');
  assert.equal(await display(),false);
  f.advance(31000);f.alert();await f.tick();
  assert.equal(await display(),true);
  f.db.exec('UPDATE desk_alert_settings SET armed=(SELECT sent+1 FROM desk_push_devices)');
  assert.equal(await display(),false);
});

test('corrupt device schedule pauses delivery and keeps revocation available',async t=>{
  const f=fixture(t);
  await f.request('POST',enroll);
  f.db.exec("UPDATE desk_push_devices SET schedule='bad json'");
  f.advance(1000);f.alert();await f.tick();
  assert.equal(f.calls.length,0);
  assert.equal((await f.request()).body.schedule,null);
  assert.equal((await f.request('GET',null,{url:path+'/display'})).body.show,false);
  assert.equal((await f.request('DELETE')).body.active,false);
});

test('unreadable device data cannot send or leave the session reporting active enrollment',async t=>{
  const f=fixture(t);
  await f.request('POST',enroll);
  f.db.exec("UPDATE desk_push_devices SET envelope='broken'");
  f.advance(1000);f.alert();await f.tick();
  assert.equal(f.calls.length,0);
  assert.equal((await f.request()).body.active,false);
});

test('logout, revocation, absolute expiry and legacy idle expiry remove subscriptions',async t=>{
  for(const revoke of ['DELETE FROM sessions','UPDATE sessions SET active=0','UPDATE sessions SET expires=0']){
    const f=fixture(t);
    await f.request('POST',enroll);
    f.db.exec(revoke);
    if(!revoke.startsWith('DELETE'))await f.tick();
    assert.equal(f.db.prepare('SELECT count(*) n FROM desk_push_devices').get().n,0);
    assert.equal(f.calls.length,0);
  }
});

test('gone targets are removed, redirect and transient failures stay private without retries',async t=>{
  for(const statusCode of [404,410,302,503]){
    const f=fixture(t,{send:async()=>{throw {statusCode,endpoint:subscription.endpoint};}});
    await f.request('POST',enroll);
    f.advance(1000);f.alert();await f.tick();
    const {body}=await f.request();
    assert.equal(body.active,![404,410].includes(statusCode));
    assert.equal((await f.request('GET',null,{url:path+'/display'})).body.show,false);
    assert.doesNotMatch(JSON.stringify(body),/googleapis/);
    f.advance(61000);await f.tick();
    assert.equal(f.calls.length,1);
  }
});

const testNotice={action:'test',confirm:true,schedule};
const attemptAt=(f,i=0)=>JSON.parse(f.calls[i][1]).attempt;
const display=(f,attempt)=>f.request('GET',null,{url:path+'/display',headers:{'x-desk-delivery':attempt}});

test('test requires explicit owner intent, enrollment and CSRF, has a separate cooldown and no alert writes',async t=>{
  const f=fixture(t);
  assert.equal((await f.request('POST',testNotice)).code,409);
  await f.request('POST',enroll);
  assert.equal((await f.request('POST',testNotice,{headers:{}})).code,403);
  assert.equal((await f.request('POST',{...testNotice,confirm:false})).code,409);
  assert.equal(f.calls.length,0);
  f.db.exec('UPDATE desk_alert_settings SET armed=NULL');
  const results=await Promise.all([f.request('POST',testNotice),f.request('POST',testNotice)]);
  assert.deepEqual(results.map(r=>r.code).sort(),[200,429]);
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0][2].topic,'desk-test');
  const attempt=attemptAt(f);
  assert.equal((await display(f,attempt)).body.test,true);
  assert.equal((await display(f,attempt)).body.show,true);
  assert.equal(f.db.prepare('SELECT count(*) n FROM desk_setup_alerts').get().n,0);
  f.db.exec('UPDATE desk_alert_settings SET armed=1');
  f.advance(1000);f.alert();await f.tick();
  assert.equal(f.calls.length,2);
  assert.equal((await display(f,attemptAt(f,1))).body.test,false);
  assert.equal((await display(f,attempt)).body.test,true);
  f.restart();
  assert.equal((await f.request('POST',testNotice)).code,429);
  f.advance(60000);
  assert.equal((await display(f,attempt)).body.show,false);
  assert.equal((await f.request('POST',testNotice)).body.test,'accepted');
  const {body}=await f.request();
  assert.deepEqual(body.history.map(h=>h.kind),['test','setup','test']);
  assert.doesNotMatch(JSON.stringify(body),/test-token|NEVER_INCLUDE|googleapis|insecure|opaque|attempt|12345/);
});

test('test honors saved and unsynced quiet schedules, records suppressions and never replays them',async t=>{
  const f=fixture(t);
  await f.request('POST',enroll);
  assert.equal((await f.request('POST',{...testNotice,schedule:{...schedule,start:''}})).body.test,'quiet');
  f.advance(60000);
  await f.request('POST',{action:'schedule',schedule:{...schedule,end:''}});
  assert.equal((await f.request('POST',testNotice)).body.test,'quiet');
  f.advance(1000);f.alert();await f.tick();
  await f.request('POST',{action:'schedule',schedule});
  await f.tick();
  assert.equal(f.calls.length,0);
  assert.deepEqual((await f.request()).body.history.map(r=>r.outcome),['quiet','quiet','quiet']);
  f.advance(300000);f.alert(200000);await f.tick();
  f.alert();await f.tick();
  f.alert();await f.tick();
  assert.deepEqual((await f.request()).body.history.slice(0,3).map(r=>r.outcome),['cooldown','accepted','stale']);
});

test('delivery outcomes and authenticated browser receipts remain separate and session scoped',async t=>{
  const f=fixture(t);
  await f.request('POST',enroll);
  await f.request('POST',testNotice);
  const attempt=attemptAt(f);
  const receipt={action:'receipt',attempt,browser:'shown'};
  assert.equal((await f.request('POST',receipt,{headers:{}})).code,403);
  assert.equal((await f.request('POST',{...receipt,browser:'invalid'})).code,400);
  assert.equal((await display(f,'other')).body.show,false);
  f.db.exec("INSERT INTO sessions VALUES('other',2800000000000,1800000000000)");
  const other={auth:{session:{id:'other'}}};
  assert.deepEqual((await f.request('GET',null,other)).body.history,[]);
  assert.equal((await f.request('GET',null,{...other,url:path+'/display',headers:{'x-desk-delivery':attempt}})).body.show,false);
  await f.request('POST',receipt,other);
  assert.equal((await f.request()).body.history[0].browser,null);
  await f.request('POST',receipt);
  await f.request('POST',{...receipt,browser:'blocked'});
  const {body}=await f.request();
  assert.equal(body.history[0].outcome,'accepted');
  assert.equal(body.history[0].browser,'shown');
  assert.equal((await display(f,attempt)).body.show,false);
  f.db.exec('DELETE FROM sessions');
  assert.equal(f.db.prepare('SELECT count(*) n FROM desk_push_history').get().n,0);
});

test('history survives provider expiry without retaining a recipient and is capped and removed on revoke',async t=>{
  const f=fixture(t,{send:async()=>{throw {statusCode:410};}});
  await f.request('POST',enroll);
  const result=await f.request('POST',testNotice);
  assert.equal(result.body.active,false);
  assert.equal(result.body.history[0].outcome,'expired');
  assert.equal((await display(f,attemptAt(f))).body.show,false);
  await f.request('POST',enroll);
  for(let i=0;i<40;i++){f.advance(61000);await f.request('POST',{...testNotice,schedule:null});}
  assert.equal((await f.request()).body.history.length,30);
  assert.equal(f.db.prepare('SELECT count(*) n FROM desk_push_history').get().n,30);
  assert.deepEqual((await f.request('DELETE')).body.history,[]);
});

test('an in-flight test cannot update a revoked or replaced device',async t=>{
  let release,started;
  const start=new Promise(r=>{started=r;});
  const f=fixture(t,{send:async()=>{started();await new Promise(r=>{release=r;});throw {statusCode:410};}});
  await f.request('POST',enroll);
  const pending=f.request('POST',testNotice);
  await start;
  assert.equal((await f.request()).body.history[0].outcome,'sending');
  await f.request('DELETE');
  await f.request('POST',enroll);
  release();await pending;
  const {body}=await f.request();
  assert.equal(body.active,true);
  assert.deepEqual(body.history,[]);
});

test('worker displays authorized notices even with a visible tab, ignores supplied content and reports browser outcomes',async t=>{
  const f=fixture(t);
  await f.request('POST',enroll);
  const handlers={},notices=[];
  let blocked=false;
  const self={addEventListener:(name,fn)=>{handlers[name]=fn;},clients:{matchAll:async()=>[{visibilityState:'visible'}]},
    registration:{showNotification:async(...args)=>{if(blocked)throw Error();notices.push(args);}}};
  const fetch=async(url,opts)=>{
    const headers=Object.fromEntries(Object.entries(opts.headers).map(([k,v])=>[k.toLowerCase(),v]));
    const result=await f.request(opts.method||'GET',opts.body&&JSON.parse(opts.body),{url,headers});
    return {ok:result.code===200,json:async()=>result.body};
  };
  runInNewContext(readFileSync('public/desk-worker.js','utf8'),{self,AbortSignal,fetch});
  const deliver=async attempt=>{
    let work;
    handlers.push({data:{json:()=>({attempt,text:'DO_NOT_SHOW'})},waitUntil:p=>{work=p;}});
    await work;
  };
  await f.request('POST',testNotice);
  await deliver('00000000-0000-0000-0000-000000000000');
  assert.equal(notices.length,0);
  await deliver(attemptAt(f));await deliver(attemptAt(f));
  assert.equal(notices.length,1);
  assert.match(notices[0][1].body,/Test notification/);
  assert.equal((await f.request()).body.history[0].browser,'shown');
  f.advance(1000);f.alert();await f.tick();await deliver(attemptAt(f,1));
  assert.equal(notices.length,2);
  assert.match(notices[1][1].body,/new alert/);
  assert.doesNotMatch(JSON.stringify(notices),/DO_NOT_SHOW|NEVER_INCLUDE/);
  f.advance(60000);blocked=true;await f.request('POST',testNotice);await deliver(attemptAt(f,2));
  assert.equal((await f.request()).body.history[0].browser,'blocked');
  f.advance(60000);blocked=false;await f.request('POST',testNotice);
  await f.request('POST',{action:'schedule',schedule:{...schedule,end:''}});
  await deliver(attemptAt(f,3));
  assert.equal((await f.request()).body.history[0].browser,'suppressed');
  assert.equal(notices.length,2);
});

test('delivery history stores safe categories only, including allowlisted Apple reasons',async t=>{
  const apple={...enroll,subscription:{...subscription,endpoint:'https://web.push.apple.com/opaque-example-fixture'}};
  for(const [error,reason,input=apple] of [
    [{statusCode:403,body:'{"reason":"BadJwtToken","info":"PRIVATE"}'},'HTTP 403 · BadJwtToken'],
    [{statusCode:403,body:'{"reason":"VapidPkHashMismatch"}'},'HTTP 403 · VapidPkHashMismatch'],
    [{statusCode:400,body:'{"reason":"PRIVATE"}'},'HTTP 400'],
    [{statusCode:403,body:'{"reason":"BadJwtToken"}'},'HTTP 403',enroll],
    [{statusCode:429,body:'PRIVATE'},'HTTP 429'],
    [{code:'EAI_AGAIN'},'DNS lookup failed'],
    [{message:'Socket timeout'},'Connection timed out'],
    [{code:'ECONNRESET'},'Connection failed'],
    [{code:'CERT_HAS_EXPIRED'},'TLS negotiation failed'],
    [{code:'ERR_CRYPTO_ECDH_INVALID_PUBLIC_KEY'},'Push key rejected locally'],
    [{code:'PRIVATE',message:'PRIVATE'},'No provider status available'],
  ]){
    const f=fixture(t,{send:async()=>{throw {...error,headers:{authorization:'PRIVATE'},endpoint:'PRIVATE'};}});
    await f.request('POST',input);
    assert.equal((await f.request('POST',testNotice)).body.test,'failed');
    f.advance(1000);f.alert();await f.tick();
    f.restart();
    const {body}=await f.request();
    assert.equal(body.active,true);
    assert.equal(body.result,'failed');
    assert.equal(body.history.length,2);
    for(const entry of body.history){
      assert.equal(entry.outcome,'failed');
      assert.equal(entry.failure,reason);
    }
    assert.doesNotMatch(JSON.stringify(body),/PRIVATE|example-fixture|endpoint|authorization|web.push.apple.com/);
    assert.doesNotMatch(JSON.stringify(f.db.prepare('SELECT * FROM desk_push_history').all()),/PRIVATE|example-fixture|endpoint|authorization|web.push.apple.com/);
    assert.equal((await display(f,attemptAt(f))).body.show,false);
  }
});

test('Apple test and setup requests omit Topic while other providers retain separate topics',async t=>{
  // Inspect the actual request builder with ephemeral keys. No network or provider calls.
  const vapidDetails={subject:'mailto:test@example.org',...generateVAPIDKeys()};
  const keys={p256dh:generateVAPIDKeys().publicKey,auth:randomBytes(16).toString('base64url')};
  for(const endpoint of ['https://web.push.apple.com/opaque-example-fixture',subscription.endpoint,
    'https://updates.push.services.mozilla.com/wpush/v2/opaque-example-fixture']){
    const f=fixture(t);
    await f.request('POST',{...enroll,subscription:{endpoint,keys}});
    assert.equal((await f.request('POST',testNotice)).body.test,'accepted');
    f.advance(1000);f.alert();await f.tick();
    assert.equal(f.calls.length,2);
    for(const [i,[device,body,options]] of f.calls.entries()){
      const {headers}=generateRequestDetails(device,body,{...options,vapidDetails});
      assert.equal(headers.TTL,25);
      assert.equal(headers.Urgency,'normal');
      assert.ok(headers.Authorization);
      if(endpoint.startsWith('https://web.push.apple.com/')){
        assert.ok(!Object.keys(headers).some(name=>name.toLowerCase()==='topic'),'Apple request must omit Topic');
      }else assert.equal(headers.Topic,i===0?'desk-test':'desk-alerts');
      assert.equal((await display(f,attemptAt(f,i))).body.test,i===0);
    }
  }
});

test('lock screen test waits for the server timer, rate limits and leaves automatic setup delivery independent',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(t),delayed={...testNotice,action:'test-after-lock'};
  await f.request('POST',enroll);
  assert.equal((await f.request('POST',{...delayed,confirm:false})).code,409);
  assert.equal((await f.request('POST',delayed)).code,202);
  assert.equal((await f.request('POST',testNotice)).code,429);
  assert.equal((await f.request('POST',delayed)).code,429);
  f.advance(14999);t.mock.timers.tick(14999);
  assert.equal(f.calls.length,0);
  f.advance(1);t.mock.timers.tick(1);
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0][2].topic,'desk-test');
  assert.equal((await f.request('POST',testNotice)).code,429);
  f.advance(1000);f.alert();await f.tick();
  assert.equal(f.calls.length,2);
});

test('delayed test checks mute, revocation, replacement, session expiry, restart and overdue timers before delivery',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const reason of ['mute','revoke','replace','expiry','restart','late']){
    const f=fixture(t);
    await f.request('POST',enroll);
    assert.equal((await f.request('POST',{...testNotice,action:'test-after-lock'})).code,202);
    if(reason==='mute')await f.request('POST',{action:'schedule',schedule:{...schedule,start:'10:00',end:'19:00'}});
    if(reason==='revoke')await f.request('DELETE');
    if(reason==='replace')await f.request('POST',enroll);
    if(reason==='expiry')f.db.exec('DELETE FROM sessions');
    if(reason==='restart')f.restart();
    if(reason==='late')f.advance(31000);
    f.advance(15000);t.mock.timers.tick(15000);
    assert.equal(f.calls.length,0,reason);
    if(reason==='mute')assert.equal((await f.request()).body.history[0].outcome,'quiet');
  }
});
