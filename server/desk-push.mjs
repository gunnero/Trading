import {createHash,randomUUID} from 'node:crypto';
import {sendNotification} from 'web-push';

const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const appleOrigin='https://web.push.apple.com';
const isApplePush=subscription=>subscription.endpoint.startsWith(appleOrigin+'/');
const endpoints=new Map([
  ['https://fcm.googleapis.com',/^\/fcm\/send\/[a-zA-Z0-9_:-]{16,2048}$/],
  ['https://updates.push.services.mozilla.com',/^\/wpush\/v2\/[a-zA-Z0-9_-]{16,2048}$/],
  [appleOrigin,/^\/[a-zA-Z0-9_-]{16,2048}$/],
]);
function encoded(raw,size){
  if(typeof raw!=='string'||raw.length>128||!/^[A-Za-z0-9_-]+$/.test(raw))return false;
  const value=Buffer.from(raw,'base64url');
  return value.length===size&&value.toString('base64url')===raw&&(size!==65||value[0]===4);
}

// Only fixed categories and numeric HTTP statuses enter delivery history.
// Never persist provider bodies, headers, endpoints, keys or exceptions.
const appleReasons=new Set([
  'BadTtl','BadUrgency','BadWebPushRequest','BadWebPushTopic','VapidPkHashMismatch',
  'IdleTimeout','BadAuthorizationHeader','BadJwtToken','BadVapidPublicKey','BadPath',
  'MethodNotAllowed','PayloadTooLarge','TooManyRequests','InternalServerError','ServiceUnavailable','Shutdown',
]);
function failureCategory(error,subscription){
  const status=error?.statusCode;
  if(Number.isInteger(status)&&status>=300&&status<=599){
    const label='HTTP '+status;
    if(isApplePush(subscription)&&
       typeof error.body==='string'&&error.body.length<2048){
      try{
        const reason=JSON.parse(error.body)?.reason;
        if(appleReasons.has(reason))return label+' · '+reason;
      }catch{/* Ignore non-JSON bodies. */}
    }
    return label;
  }
  const code=error?.code;
  if(['ENOTFOUND','EAI_AGAIN','EAI_FAIL'].includes(code))return 'DNS lookup failed';
  if(['ETIMEDOUT','ESOCKETTIMEDOUT'].includes(code)||error?.message==='Socket timeout')return 'Connection timed out';
  if(['ECONNREFUSED','ECONNRESET','EHOSTUNREACH','ENETUNREACH','EPIPE'].includes(code))return 'Connection failed';
  if(['CERT_HAS_EXPIRED','CERT_NOT_YET_VALID','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
      'ERR_TLS_CERT_ALTNAME_INVALID','EPROTO','ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR'].includes(code))return 'TLS negotiation failed';
  if(['ERR_CRYPTO_ECDH_INVALID_PUBLIC_KEY','ERR_CRYPTO_INVALID_KEYLEN','ERR_CRYPTO_INVALID_KEYTYPE'].includes(code))
    return 'Push key rejected locally';
  return 'No provider status available';
}

export function pushConfig(secure,env=process.env){
  if(!secure||env.NODE_ENV==='test'||env.OPENING_BELL_WEB_PUSH!=='1')return null;
  const {OPENING_BELL_PUSH_SUBJECT:subject,OPENING_BELL_PUSH_PUBLIC:publicKey,OPENING_BELL_PUSH_PRIVATE:privateKey}=env;
  if(typeof subject!=='string'||!/^mailto:[^\s@?#]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(subject)||
    !encoded(publicKey,65)||!encoded(privateKey,32))return null;
  return {subject,publicKey,privateKey};
}

export function cleanSubscription(raw){
  const {endpoint,keys}=raw||{};
  if(typeof endpoint!=='string'||endpoint.length>2200||!encoded(keys?.p256dh,65)||!encoded(keys?.auth,16))return null;
  try{
    const url=new URL(endpoint);
    if(endpoint!==url.origin+url.pathname||!endpoints.get(url.origin)?.test(url.pathname))return null;
    return {endpoint,keys:{auth:keys.auth,p256dh:keys.p256dh}};
  }catch{return null;}
}

export function deviceSchedule(input){
  if(!input||typeof input!=='object')return null;
  const {start,end,muteUntil,zone,foreground}=input;
  if(![start,end].every(v=>typeof v==='string'&&(!v||time.test(v)))||
    !Number.isSafeInteger(muteUntil)||muteUntil<0||typeof foreground!=='boolean'||
    typeof zone!=='string'||zone.length>70)return null;
  try{
    const z=new Intl.DateTimeFormat('en',{timeZone:zone}).resolvedOptions().timeZone;
    return {start,end,muteUntil,zone:z,foreground};
  }catch{return null;}
}

export function quietAt(schedule,at){
  if(!schedule||schedule.muteUntil>at)return true;
  const {start,end,zone}=schedule;
  if(!start&&!end||start===end)return false;
  if(!start||!end)return true;
  const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:zone}).format(at);
  return start<end?clock>=start&&clock<end:clock>=start||clock<end;
}

async function input(req){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return null;
  let bytes=0;
  const chunks=[];
  for await(const chunk of req){
    bytes+=chunk.length;
    if(bytes>8192)return null;
    chunks.push(chunk);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return null;}
}

// The existing auth middleware checks origin, session and CSRF before this
// handler. No subscription endpoint, auth material or session id leaves it.
export function deskPush(account,{config=null,send=sendNotification,background=true}={}){
  const {db,now}=account;
  let closed=false,busy=false;
  const installed=!!config||!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='desk_push_devices'").get();
  if(installed)db.exec(
    'CREATE TABLE IF NOT EXISTS desk_push_devices (session TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,'+
    'recipient TEXT UNIQUE NOT NULL, envelope TEXT NOT NULL, schedule TEXT NOT NULL, joined INTEGER NOT NULL,'+
    "cursor INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0, sent_sequence INTEGER NOT NULL DEFAULT 0, result TEXT NOT NULL DEFAULT 'ready');"+
    'CREATE TRIGGER IF NOT EXISTS desk_push_session_cleanup AFTER DELETE ON sessions BEGIN '+
    'DELETE FROM desk_push_devices WHERE session=OLD.id; END;'
  );
  if(config&&!db.prepare('PRAGMA table_info(desk_push_devices)').all().some(column=>column.name==='sent_sequence'))
    db.exec('ALTER TABLE desk_push_devices ADD COLUMN sent_sequence INTEGER NOT NULL DEFAULT 0');
  // Only opaque, session-bound attempt IDs go over the push channel. Keep
  // diagnostics independent of the endpoint so a 410 remains explainable.
  if(installed)db.exec(`
    CREATE TABLE IF NOT EXISTS desk_push_history(
      session TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      attempt TEXT PRIMARY KEY, kind TEXT NOT NULL, at INTEGER NOT NULL,
      sequence INTEGER, outcome TEXT NOT NULL, browser TEXT
    );
    CREATE INDEX IF NOT EXISTS desk_push_by_session ON desk_push_history(session,at);
    CREATE TRIGGER IF NOT EXISTS desk_push_history_cleanup AFTER DELETE ON sessions BEGIN
      DELETE FROM desk_push_history WHERE session=OLD.id;
    END;
  `);
  const get=id=>installed&&db.prepare('SELECT * FROM desk_push_devices WHERE session=?').get(id);
  // One short-lived owner test per session. Never persist or replay one on
  // restart. Revalidate the exact enrollment and quiet hours at send time.
  const pendingTests=new Map();
  function cancelTest(id){
    clearTimeout(pendingTests.get(id));
    pendingTests.delete(id);
  }
  function scheduleTest(id,envelope,requested,schedule){
    const timer=setTimeout(async()=>{
      pendingTests.delete(id);
      try{
        if(closed||!validSession(id))return;
        const row=get(id),at=now();
        if(!row||row.envelope!==envelope||at<requested||at-requested>30000)return;
        if(quietAt(scheduleFor(row),at)||quietAt(schedule,at)){
          record(id,'test',at,'quiet');
          return;
        }
        await dispatch(row,'test',at);
      }catch{/* No retry after an uncertain delivery. */}
    },15000);
    timer.unref?.();
    pendingTests.set(id,timer);
  }
  function remove(id){
    cancelTest(id);
    if(installed)db.prepare('DELETE FROM desk_push_devices WHERE session=?').run(id);
  }
  function validSession(id){
    const session=db.prepare('SELECT * FROM sessions WHERE id=?').get(id);
    // Use the same idle deadline as sign-in, including legacy sessions.
    if(session&&session.expires>now()&&account.profile(session).idleExpiresAt>now())return true;
    remove(id);
    return false;
  }
  function scheduleFor(row){
    try{return deviceSchedule(JSON.parse(row.schedule));}catch{return null;}
  }
  function decode(row){
    try{return cleanSubscription(JSON.parse(account.decrypt(row.envelope,'desk-push:'+row.session)));}
    catch{return null;}
  }
  function record(id,kind,at,outcome,sequence=null){
    const attempt=randomUUID();
    db.prepare('INSERT INTO desk_push_history(session,attempt,kind,at,outcome,sequence) VALUES(?,?,?,?,?,?)')
      .run(id,attempt,kind,at,outcome,sequence);
    db.prepare(`DELETE FROM desk_push_history WHERE session=? AND rowid NOT IN
      (SELECT rowid FROM desk_push_history WHERE session=? ORDER BY rowid DESC LIMIT 30)`).run(id,id);
    return attempt;
  }
  const recentTest=id=>db.prepare("SELECT max(at) AS at FROM desk_push_history WHERE session=? AND kind='test'").get(id).at;
  function status(id){
    const device=get(id);
    const sub=device&&decode(device);
    // Compare the actual subscription, including rotated keys, without returning
    // a provider endpoint or a cross-session identifier to the page.
    const binding=sub?createHash('sha256').update(JSON.stringify([account.csrf(id),sub.endpoint,sub.keys.p256dh,sub.keys.auth])).digest('hex'):null;
    const history=installed?db.prepare('SELECT kind,at,outcome,browser FROM desk_push_history WHERE session=? ORDER BY rowid DESC LIMIT 30').all(id):[];
    for(const item of history){
      if(item.outcome.startsWith('failed:')){
        item.failure=item.outcome.slice(7);
        item.outcome='failed';
      }
    }
    return {available:!!config,active:!!device,...(config&&{publicKey:config.publicKey}),
      ...(installed&&{history}),...(device&&{binding,schedule:scheduleFor(device),result:device.result})};
  }
  function checkDisplay(id,attempt){
    const device=get(id),at=now();
    if(!config||!device)return {show:false};
    const item=attempt?db.prepare('SELECT * FROM desk_push_history WHERE session=? AND attempt=?').get(id,attempt):
      {kind:'setup',at:device.sent,sequence:device.sent_sequence,outcome:device.result};
    if(!item||item.browser||!['sending','accepted'].includes(item.outcome)||item.at<device.joined)return {show:false};
    const schedule=scheduleFor(device),settings=item.kind==='setup'?armed():null;
    const show=at>=item.at&&at-item.at<30000&&!quietAt(schedule,at)&&
      (item.kind==='test'||(settings?.armed!=null&&item.at>settings.armed&&item.sequence>settings.observed));
    // Older workers use the original GET during a rolling update.
    return attempt?{show,test:item.kind==='test',csrf:account.csrf(id)}:{show,foreground:false};
  }
  const armed=()=>db.prepare('SELECT armed,observed FROM desk_alert_settings WHERE id=1').get();
  const latest=()=>db.prepare('SELECT COALESCE(max(rowid),0) AS n FROM desk_setup_alerts').get().n;
  async function middleware(req,res,next){
    const path=new URL(req.url,'http://localhost').pathname;
    if(!['/api/alerts/push','/api/alerts/push/display'].includes(path))return next();
    const reply=(code,value={})=>{
      res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(value));
    };
    const id=req.auth?.session?.id;
    try{
      if(!id||!validSession(id))return reply(401);
      if(path.endsWith('/display')){
        if(req.method!=='GET')return reply(405);
        return reply(200,checkDisplay(id,req.headers['x-desk-delivery']));
      }
      if(req.method==='GET')return reply(200,status(id));
      if(!['POST','DELETE'].includes(req.method))return reply(405);
      if(!req.headers['x-csrf-token']||req.headers['x-csrf-token']!==account.csrf(id))return reply(403);
      if(req.method==='DELETE'){
        remove(id);
        if(installed)db.prepare('DELETE FROM desk_push_history WHERE session=?').run(id);
        return reply(200,status(id));
      }
      if(!config)return reply(503);
      const data=await input(req);
      if(closed||!validSession(id))return reply(401);
      if(data?.action==='receipt'){
        const device=get(id);
        if(!device||typeof data.attempt!=='string'||!['shown','blocked','suppressed'].includes(data.browser))return reply(400);
        db.prepare(`UPDATE desk_push_history SET browser=? WHERE session=? AND attempt=? AND at>=?
          AND outcome IN ('sending','accepted') AND browser IS NULL`)
          .run(data.browser,id,data.attempt,Math.max(device.joined,now()-60000));
        return reply(200);
      }
      if(data?.action==='test'||data?.action==='test-after-lock'){
        const row=get(id),at=now();
        if(!row||data.confirm!==true)return reply(409);
        const last=recentTest(id);
        if(pendingTests.has(id)||(last!==null&&at-last<60000))return reply(429);
        if(quietAt(scheduleFor(row),at)||quietAt(deviceSchedule(data.schedule),at)){
          record(id,'test',at,'quiet');
          return reply(200,{...status(id),test:'quiet'});
        }
        if(data.action==='test-after-lock'){
          scheduleTest(id,row.envelope,at,deviceSchedule(data.schedule));
          return reply(202,{test:'scheduled'});
        }
        const test=await dispatch(row,'test',at);
        if(closed||!validSession(id))return reply(401);
        return reply(200,{...status(id),test});
      }
      const settings=deviceSchedule(data?.schedule);
      if(!settings)return reply(400);
      if(data.action==='schedule'){
        if(!get(id))return reply(409);
        db.prepare('UPDATE desk_push_devices SET schedule=? WHERE session=?').run(JSON.stringify(settings),id);
      }else if(data.action==='subscribe'&&data.consent===true){
        const subscription=cleanSubscription(data.subscription);
        if(!subscription)return reply(400);
        const recipient=createHash('sha256').update(subscription.endpoint).digest('hex');
        const registered=db.prepare('SELECT session FROM desk_push_devices WHERE recipient=?').get(recipient);
        if(registered&&registered.session!==id&&validSession(registered.session))return reply(409);
        const envelope=account.encrypt(JSON.stringify(subscription),'desk-push:'+id);
        db.prepare('INSERT OR REPLACE INTO desk_push_devices(session,recipient,envelope,schedule,joined,cursor) VALUES(?,?,?,?,?,?)')
          .run(id,recipient,envelope,JSON.stringify(settings),now(),latest());
        cancelTest(id);
      }else return reply(400);
      return reply(200,status(id));
    }catch{return reply(503);}
  }

  async function notify(id){
    if(closed||!validSession(id)||!config)return;
    const row=get(id);
    if(!row)return;
    const upper=latest();
    if(upper<=row.cursor)return;
    const settings=armed();
    const schedule=scheduleFor(row),at=now();
    // Consume every sequence once, even on quiet hours, failed delivery,
    // duplicate timers and restarts. Never replay a stale or muted backlog.
    const claim=db.prepare('UPDATE desk_push_devices SET cursor=? WHERE session=? AND cursor=?')
      .run(upper,id,row.cursor);
    if(!claim.changes)return;
    const skip=reason=>record(id,'setup',at,reason);
    if(settings?.armed==null)return skip('paused');
    if(quietAt(schedule,at))return skip('quiet');
    if(at-row.sent<30000)return skip('cooldown');
    if(upper<=settings.observed)return skip('read');
    let reason='stale';
    const eligible=db.prepare('SELECT rowid,detail FROM desk_setup_alerts WHERE rowid>? AND rowid<=? ORDER BY rowid DESC LIMIT 250')
      .all(Math.max(row.cursor,settings.observed),upper).find(({detail})=>{
        let alert;
        try{alert=JSON.parse(detail);}catch{return false;}
        const date=alert?.lostAt??alert?.confirmedAt;
        if(typeof date!=='string')return false;
        const instant=Date.parse(date);
        if(!(instant>Math.max(settings.armed,row.joined)&&instant<=at&&at-instant<180000&&new Date(instant).toISOString()===date))return false;
        if(quietAt(schedule,instant)){reason='quiet';return false;}
        return true;
      });
    if(!eligible)return skip(reason);
    await dispatch(row,'setup',at,eligible.rowid);
  }

  async function dispatch(row,kind,at,sequence=null){
    const id=row.session,subscription=decode(row);
    if(!subscription){
      remove(id);record(id,kind,at,'invalid');return 'invalid';
    }
    // The synchronous insert claims a test before any network wait. Test
    // messages never advance the setup cursor or consume its cooldown.
    const attempt=record(id,kind,at,'sending',sequence);
    if(kind==='setup')db.prepare("UPDATE desk_push_devices SET sent=?,sent_sequence=?,result='sending' WHERE session=?").run(at,sequence,id);
    let result='accepted',failure;
    try{
      const options={vapidDetails:config,TTL:25,timeout:6000,urgency:'normal'};
      // Apple rejected the optional Topic header. Desk already deduplicates each batch.
      if(!isApplePush(subscription))options.topic=kind==='test'?'desk-test':'desk-alerts';
      await send(subscription,JSON.stringify({attempt}),options);
    }catch(error){
      result=[404,410].includes(error?.statusCode)?'expired':'failed';
      if(result==='failed')failure=failureCategory(error,subscription);
    }
    if(closed)return;
    db.prepare('UPDATE desk_push_history SET outcome=? WHERE session=? AND attempt=?').run(failure?'failed:'+failure:result,id,attempt);
    if(result==='expired')db.prepare('DELETE FROM desk_push_devices WHERE session=? AND envelope=?').run(id,row.envelope);
    else if(kind==='setup')db.prepare('UPDATE desk_push_devices SET result=? WHERE session=? AND envelope=?').run(result,id,row.envelope);
    return result;
  }
  async function tick(){
    if(!installed||busy||closed)return;
    busy=true;
    try{
      const devices=db.prepare('SELECT session FROM desk_push_devices').all();
      for(const {session} of devices)await notify(session).catch(()=>{});
    }catch{/* Fail closed. Never include browser endpoints in logs. */}
    finally{busy=false;}
  }
  const timer=installed&&background?setInterval(tick,15000).unref():null;
  return {middleware,tick,close(){closed=true;clearInterval(timer);for(const id of pendingTests.keys())cancelTest(id);}};
}
