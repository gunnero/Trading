import {test} from 'node:test';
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
  assert.equal(payload,'{}');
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

test('worker ignores supplied payloads, rechecks current authorization and avoids foreground duplicates',async()=>{
  let allowed=false,foreground=false;
  const handlers={},notices=[];
  const self={addEventListener:(name,fn)=>{handlers[name]=fn;},clients:{matchAll:async()=>[{visibilityState:'visible'}]},
    registration:{showNotification:async(...args)=>notices.push(args)}};
  runInNewContext(readFileSync('public/desk-worker.js','utf8'),{self,AbortSignal,fetch:async(url,opts)=>{
    assert.equal(url,path+'/display');assert.equal(opts.redirect,'error');
    return {ok:true,json:async()=>({show:allowed,foreground})};
  }});
  const deliver=async()=>{
    let work;
    handlers.push({data:{text:()=> 'DO_NOT_SHOW'},waitUntil:p=>{work=p;}});
    await work;
  };
  await deliver();assert.equal(notices.length,0);
  allowed=true;foreground=true;
  await deliver();assert.equal(notices.length,0);
  foreground=false;
  await deliver();assert.equal(notices.length,1);
  assert.doesNotMatch(JSON.stringify(notices),/DO_NOT_SHOW/);
});
