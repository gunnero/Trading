import {useEffect,useRef,useState} from 'react';
import {apiFetch,sessionToken} from './auth-client';
import {useAuth} from './Auth';
import {readView,writeView} from './useDeskView';
import {useDisplayTime} from './DisplayTime';
import './device-push.css';

function schedule(){
  const cfg=readView('desk.delivery.v1')||{};
  return {start:cfg.start||'',end:cfg.end||'',muteUntil:cfg.muteUntil||0,
    zone:Intl.DateTimeFormat().resolvedOptions().timeZone,foreground:!!cfg.notify};
}

async function request(data){
  const response=await apiFetch('/api/alerts/push',{
    ...(data==='revoke'?{method:'DELETE'}:data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{}),
    signal:AbortSignal.timeout(8000),
  });
  if(!response.ok)throw Object.assign(Error(),{status:response.status});
  return response.json();
}

async function registration(){
  const worker=await navigator.serviceWorker?.getRegistration('/');
  if(!worker?.active||new URL(worker.active.scriptURL).pathname!=='/desk-worker.js'||!worker.pushManager)throw Error();
  return worker;
}

function applicationKey(value){
  const raw=value.replaceAll('-','+').replaceAll('_','/');
  return Uint8Array.from(atob(raw.padEnd(Math.ceil(raw.length/4)*4,'=')),c=>c.charCodeAt(0));
}

const remembered='desk.push.expected.v1';
const missing='This browser has lost its subscription. Revoke background alerts here, then enroll again.';
async function checkBrowser(info,token){
  if(!info.active){
    if(!info.available)return readView(remembered)?'Background delivery is disabled on the server.':'';
    if(info.history?.[0]?.outcome==='expired')return 'The push provider expired this subscription. Enroll again to resume.';
    if(!readView(remembered)&&window.Notification?.permission==='granted'){
      const worker=await navigator.serviceWorker?.getRegistration('/');
      if(await worker?.pushManager?.getSubscription())return 'Browser permission is on, but this session is not enrolled. Enable background alerts to resume.';
    }
    return readView(remembered)?'Background alerts are no longer enrolled for this session. Enroll again to resume.':'';
  }
  if(!info.available)return 'Background delivery is disabled on the server.';
  if(!window.Notification||Notification.permission!=='granted')return 'Notification permission is missing. Check the website permission in your browser.';
  const worker=await registration().catch(()=>null);
  if(!worker)return 'The notification worker is unavailable. Retry after the page finishes loading.';
  const sub=await worker.pushManager.getSubscription();
  if(!sub||sub.expirationTime&&sub.expirationTime<=Date.now())return missing;
  const {endpoint,keys}=sub.toJSON();
  const bytes=new TextEncoder().encode(JSON.stringify([token,endpoint,keys.p256dh,keys.auth]));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const binding=Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
  if(binding!==info.binding)return 'The browser subscription differs from this session. Revoke and enroll again.';
  if(!info.schedule)return 'The delivery schedule needs repair. Revoke and enroll again.';
  return '';
}

// Keep monitoring outside the modal. Never request permission, subscribe or
// replace a missing subscription as part of a background check.
export function useDevicePush(open){
  const {locked,session}=useAuth();
  const [state,setState]=useState({}),[busy,wait]=useState(false),[revision,reload]=useState(0);
  const active=useRef(false),pending=useRef(Promise.resolve());
  const token=locked?null:session?.csrf;
  const refresh=()=>reload(n=>n+1);
  const supported=window.isSecureContext&&!!window.Notification&&!!window.PushManager&&!!navigator.serviceWorker;
  useEffect(()=>{
    if(!import.meta.env.PROD||!token){setState({});return;}
    let disposed=false,timer;
    const current=()=>!disposed&&!active.current&&sessionToken()===token;
    function sync(){
      if(!current()||document.hidden)return;
      if(!open&&!readView(remembered)&&window.Notification?.permission!=='granted')return;
      pending.current=pending.current.then(async()=>{
        if(!current())return;
        let info=await request();
        if(!current())return;
        if(info.active&&!readView(remembered))writeView(remembered,true);
        const warning=await checkBrowser(info,token);
        if(!current())return;
        if(info.active&&window.Notification?.permission==='denied'){
          info=await request('revoke');
        }else if(!warning&&info.active&&info.available&&info.schedule&&JSON.stringify(info.schedule)!==JSON.stringify(schedule())){
          info=await request({action:'schedule',schedule:schedule()});
        }
        if(current())setState({info,warning});
      }).catch(()=>{
        if(current())setState(prev=>({...prev,warning:'Cannot verify background alerts. Check your connection and retry. The last saved schedule may still apply.'}));
      });
    }
    function queue(){
      clearTimeout(timer);
      timer=setTimeout(sync,180);
    }
    const storage=event=>{if(['desk.delivery.v1',remembered,null].includes(event.key))queue();};
    sync();
    window.addEventListener('storage',storage);
    window.addEventListener('desk-delivery-changed',queue);
    window.addEventListener('focus',queue);
    window.addEventListener('online',queue);
    window.addEventListener('pageshow',queue);
    document.addEventListener('visibilitychange',queue);
    return ()=>{
      disposed=true;clearTimeout(timer);
      window.removeEventListener('storage',storage);
      window.removeEventListener('desk-delivery-changed',queue);
      window.removeEventListener('focus',queue);
      window.removeEventListener('online',queue);
      window.removeEventListener('pageshow',queue);
      document.removeEventListener('visibilitychange',queue);
    };
  },[open,token,revision]);
  const {info,warning}=state;
  const ready=!!(info?.active&&info.available&&!warning);
  const last=info?.history?.[0];
  const problem=warning||(['failed','invalid'].includes(last?.outcome)||last?.browser==='blocked'?
    'Last delivery failed. Check delivery history for the reason.':'');
  return {info,problem,ready,busy,supported,refresh,active,wait};
}

const reasons={paused:'monitoring paused',quiet:'quiet hours, mute or incomplete schedule',
  read:'already marked read',cooldown:'30-second setup cooldown',stale:'no fresh eligible setup'};
const outcomes={sending:'Attempted · provider result unconfirmed',accepted:'Accepted by push provider',
  expired:'Failed · subscription expired',invalid:'Failed · invalid subscription',failed:'Failed · provider or connection error'};
const receipts={shown:'Browser accepted display request',blocked:'Browser could not display',suppressed:'Suppressed at display check'};

function DeliveryHistory({items}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  return <details className="push-history">
    <summary>Delivery history ({items.length})</summary>
    <p>Latest 30 batches and tests for this session · {zoneLabel}. Provider acceptance alone cannot confirm a banner appeared.</p>
    {!items.length&&<p>No delivery activity recorded yet.</p>}
    <ol>{items.map(({at,kind,outcome,browser,failure},i)=><li key={at+'-'+i}>
      <span>{kind==='test'?'Test':'Setup'} · {clockStamp(at)}</span>
      <strong>{reasons[outcome]?'Suppressed · '+reasons[outcome]:failure?'Failed · '+failure:outcomes[outcome]}</strong>
      {browser?<span>{receipts[browser]}</span>:outcome==='accepted'&&<span>Browser display unconfirmed</span>}
    </li>)}</ol>
  </details>;
}

export function DevicePush({push}){
  const {locked}=useAuth();
  const {info:status,ready,busy,active,wait,supported,refresh,problem}=push;
  const replaceExpired=status?.history?.[0]?.outcome==='expired'&&!status.active;
  const [consent,confirm]=useState(false),[notice,say]=useState(''),[testAt,tested]=useState(0);
  useEffect(()=>{
    if(locked){confirm(false);say('');tested(0);}
  },[locked]);
  useEffect(()=>{
    if(!testAt)return;
    const timers=[2500,9000,18000,30000].map(ms=>setTimeout(refresh,ms));
    return ()=>timers.forEach(clearTimeout);
  },[testAt]);
  async function change(test=false){
    if(active.current||locked)return;
    const token=sessionToken();
    const current=()=>token&&token===sessionToken();
    active.current=true;wait(true);say('');
    let added=null;
    try{
      if(test){
        if(!ready)return;
        if(await checkBrowser(status,token)||!current())throw Error();
        const {test:result}=await request({action:test==='delay'?'test-after-lock':'test',confirm:true,schedule:schedule()});
        tested(Date.now());
        say(result==='scheduled'?'Test requested. Lock your phone now or switch apps. Check delivery history after 30 seconds.':
          result==='accepted'?'Push provider accepted the test. Look for a Trading Desk notification.':
          result==='quiet'?'Test suppressed. Check quiet hours and temporary mute.':'Test failed. Check delivery history.');
      }else if(status.active){
        let revoked=false,removed=false;
        try{await request('revoke');revoked=true;writeView(remembered,false);}catch{/* Try local removal too. */}
        if(!current())return;
        try{
          const subscription=await (await registration()).pushManager.getSubscription();
          removed=!subscription||await subscription.unsubscribe();
        }catch{/* Report each independent result. */}
        say(revoked?(removed?'Background alerts disabled.':'Removed from Desk. Browser permission may remain.'):
          'Desk revocation could not be confirmed. Retry or revoke this signed-in session.');
      }else{
        if(!supported||!consent||!status.available)return;
        if(await Notification.requestPermission()!=='granted'||!current())throw Error();
        const worker=await registration();
        let previous=await worker.pushManager.getSubscription();
        if(!current())throw Error();
        if(previous&&replaceExpired){
          if(!await previous.unsubscribe()||!current())throw Error();
          previous=null;
        }
        const key=applicationKey(status.publicKey);
        if(previous){
          const priorKey=new Uint8Array(previous.options?.applicationServerKey);
          if(priorKey.length!==key.length||!priorKey.every((v,i)=>v===key[i]))throw Error();
        }else added=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        if(!current()||Notification.permission!=='granted')throw Error();
        await request({action:'subscribe',consent:true,subscription:(previous||added).toJSON(),schedule:schedule()});
        writeView(remembered,true);
        say('Background alerts enabled for this signed-in session.');
      }
    }catch(error){
      if(added)await added.unsubscribe().catch(()=>{});
      say(test?(error.status===429?'Wait one minute between tests.':'Test could not be confirmed. Check delivery history before retrying.'):
        'Could not confirm enrollment. Check browser permission and administrator configuration.');
    }finally{active.current=false;wait(false);confirm(false);refresh();}
  }
  if(!status)return problem?<button type="button" className="text-button" onClick={refresh}>Retry background alert check</button>:null;
  if(!status.available&&!status.active)return <small>Background push is disabled by the administrator.</small>;
  // Installation hints only. The available browser APIs determine support.
  const appleMobile=/iPhone|iPad|iPod/.test(navigator.userAgent)||/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1;
  const standalone=navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches;
  const homeHint=appleMobile&&!standalone&&!status.active;
  const partial=!!status.schedule?.start!==!!status.schedule?.end;
  return <div className="desk-background-push">
    <strong>Background setup alerts</strong>
    <p>Receive generic notices for new setup confirmations and invalidations while monitoring is on. Signing out removes enrollment.</p>
    {homeHint&&<p>Open Trading Desk from its Home Screen icon and return here to enroll. To add the icon, use Safari → Share → Add to Home Screen. Keep Open as Web App on if shown.</p>}
    {appleMobile&&standalone&&<p>Home Screen app · {supported?'Background notices are silent. Look in Notification Center after a test.':'Background push is unavailable here. Check whether this device supports web notifications.'}</p>}
    {!status.active&&supported&&<label><input type="checkbox" disabled={busy} checked={consent} onChange={event=>confirm(event.target.checked)}/>
      {replaceExpired?'Replace this browser’s expired subscription and share its new push subscription':'Allow this device and share its push subscription'} and quiet schedule with the desk. Your browser’s push service can see delivery timing. Alerts can appear on the lock screen.</label>}
    {status.active&&<p>{ready?'Enrolled':'Enrollment needs attention'} · {status.schedule?.zone} · {partial?'Paused until both quiet times are set':'Follows saved quiet hours and temporary mute.'}</p>}
    <div className="record-line">
      {status.active&&<button type="button" className="button secondary" disabled={!ready||busy} onClick={()=>change(true)}>Send test notification</button>}
      {status.active&&<button type="button" className="button secondary" disabled={!ready||busy} onClick={()=>change('delay')}>Send test in 15 seconds</button>}
      <button type="button" className="text-button" disabled={busy} onClick={refresh}>Check again</button>
      {!supported&&!status.active&&!appleMobile&&<p>This browser cannot enable background push here.</p>}
      {(supported||status.active)&&<button type="button" className="text-button" disabled={busy||!status.active&&!consent} onClick={()=>change()}>
        {status.active?'Revoke background alerts':'Enable background alerts'}</button>}
    </div>
    {ready&&<small>One test per minute. Tests use your saved schedule and work without a market event.</small>}
    {notice&&<p role="status">{notice}</p>}
    {problem&&<p className="push-warning">{problem}</p>}
    <DeliveryHistory items={status.history||[]}/>
  </div>;
}
