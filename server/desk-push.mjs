import {createHash} from 'node:crypto';
import {sendNotification} from 'web-push';

const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const endpoints=new Map([
  ['https://fcm.googleapis.com',/^\/fcm\/send\/[a-zA-Z0-9_:-]{16,2048}$/],
  ['https://updates.push.services.mozilla.com',/^\/wpush\/v2\/[a-zA-Z0-9_-]{16,2048}$/],
  ['https://web.push.apple.com',/^\/[a-zA-Z0-9_-]{16,2048}$/],
]);
function encoded(raw,size){
  if(typeof raw!=='string'||raw.length>128||!/^[A-Za-z0-9_-]+$/.test(raw))return false;
  const value=Buffer.from(raw,'base64url');
  return value.length===size&&value.toString('base64url')===raw&&(size!==65||value[0]===4);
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
  const get=id=>installed&&db.prepare('SELECT * FROM desk_push_devices WHERE session=?').get(id);
  function remove(id){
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
  function status(id){
    const device=get(id);
    return {available:!!config,active:!!device,...(config&&{publicKey:config.publicKey}),
      ...(device&&{schedule:scheduleFor(device),result:device.result})};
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
        const device=get(id),schedule=device&&scheduleFor(device);
        const age=device?.sent?now()-device.sent:Infinity;
        const settings=config&&device?armed():null;
        const show=settings?.armed!=null&&age>=0&&age<30000&&device.sent>settings.armed&&
          device.sent_sequence>settings.observed&&['sending','accepted'].includes(device.result)&&!quietAt(schedule,now());
        return reply(200,{show,foreground:show&&schedule.foreground});
      }
      if(req.method==='GET')return reply(200,status(id));
      if(!['POST','DELETE'].includes(req.method))return reply(405);
      if(!req.headers['x-csrf-token']||req.headers['x-csrf-token']!==account.csrf(id))return reply(403);
      if(req.method==='DELETE'){
        remove(id);
        return reply(200,status(id));
      }
      if(!config)return reply(503);
      const data=await input(req);
      if(closed||!validSession(id))return reply(401);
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
    if(!claim.changes||settings?.armed==null||quietAt(schedule,at)||at-row.sent<30000)return;
    const eligible=db.prepare('SELECT rowid,detail FROM desk_setup_alerts WHERE rowid>? AND rowid<=? ORDER BY rowid DESC LIMIT 250')
      .all(Math.max(row.cursor,settings.observed),upper).find(({detail})=>{
        let alert;
        try{alert=JSON.parse(detail);}catch{return false;}
        const date=alert?.lostAt??alert?.confirmedAt;
        if(typeof date!=='string')return false;
        const instant=Date.parse(date);
        return instant>Math.max(settings.armed,row.joined)&&instant<=at&&at-instant<180000&&
          new Date(instant).toISOString()===date&&!quietAt(schedule,instant);
      });
    if(!eligible)return;
    let subscription;
    try{subscription=cleanSubscription(JSON.parse(account.decrypt(row.envelope,'desk-push:'+id)));}
    catch{/* Encrypted data can be damaged or bound to another session. */}
    if(!subscription){remove(id);return;}
    db.prepare("UPDATE desk_push_devices SET sent=?,sent_sequence=?,result='sending' WHERE session=?").run(at,eligible.rowid,id);
    let result='accepted';
    try{
      // web-push 4 uses one HTTPS request. Its transport rejects every 3xx
      // and never follows redirects. Do not log thrown errors or responses.
      await send(subscription,'{}',{vapidDetails:config,TTL:25,timeout:6000,urgency:'normal',topic:'desk-alerts'});
    }catch(error){
      result=[404,410].includes(error?.statusCode)?'expired':'failed';
    }
    if(closed)return;
    // An in-flight result may belong to a device removed or replaced meanwhile.
    if(result==='expired')db.prepare('DELETE FROM desk_push_devices WHERE session=? AND envelope=?').run(id,row.envelope);
    else db.prepare('UPDATE desk_push_devices SET result=? WHERE session=? AND envelope=?').run(result,id,row.envelope);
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
  return {middleware,tick,close(){closed=true;clearInterval(timer);}};
}
