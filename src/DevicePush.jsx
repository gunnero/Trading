import {useEffect,useRef,useState} from 'react';
import {apiFetch,sessionToken} from './auth-client';
import {useAuth} from './Auth';
import {readView} from './useDeskView';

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
  if(!response.ok)throw Error();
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

export function DevicePush(){
  const {locked}=useAuth();
  const [status,set]=useState(null),[busy,wait]=useState(false),[consent,confirm]=useState(false);
  const [notice,say]=useState('');
  const active=useRef(false),pending=useRef(Promise.resolve()),mounted=useRef(false);
  const supported=window.isSecureContext&&!!window.Notification&&!!window.PushManager&&!!navigator.serviceWorker;
  useEffect(()=>{
    if(!import.meta.env.PROD||locked){confirm(false);set(null);return;}
    mounted.current=true;
    let disposed=false;
    function sync(){
      // Serialize changes so rapid mute / quiet-hour edits cannot arrive out of order.
      pending.current=pending.current.then(async()=>{
        if(disposed)return;
        let info=await request();
        if(disposed||active.current)return;
        if(info.active&&window.Notification&&Notification.permission!=='granted')info=await request('revoke');
        else if(info.active&&info.available&&info.schedule&&JSON.stringify(info.schedule)!==JSON.stringify(schedule()))
          info=await request({action:'schedule',schedule:schedule()});
        if(!disposed){set(info);say('');}
      }).catch(()=>{
        if(!disposed)say('Could not sync delivery. The previous server schedule may still apply. Reopen notifications to retry.');
      });
    }
    const storage=event=>{if(event.key==='desk.delivery.v1')sync();};
    sync();
    window.addEventListener('storage',storage);
    window.addEventListener('desk-delivery-changed',sync);
    window.addEventListener('focus',sync);
    return ()=>{
      disposed=true;
      mounted.current=false;
      window.removeEventListener('storage',storage);
      window.removeEventListener('desk-delivery-changed',sync);
      window.removeEventListener('focus',sync);
    };
  },[locked]);
  async function change(){
    if(active.current||locked)return;
    const token=sessionToken();
    const current=()=>token&&token===sessionToken()&&mounted.current;
    active.current=true;wait(true);say('');
    let added=null;
    try{
      if(status.active){
        let revoked=false,removed=false;
        try{set(await request('revoke'));revoked=true;}catch{/* Still try local revocation. */}
        try{
          const subscription=await (await registration()).pushManager.getSubscription();
          removed=!subscription||await subscription.unsubscribe();
        }catch{/* Report each independent result. */}
        say(revoked?(removed?'Background alerts disabled.':'Removed from the desk. Browser permission may remain.'):
          'Desk revocation could not be confirmed. Retry or revoke this signed-in session.');
      }else{
        if(!supported||!consent||!status.available)return;
        // Keep the browser permission prompt directly inside the owner's click.
        if(await Notification.requestPermission()!=='granted'||!current())throw Error();
        const worker=await registration();
        const previous=await worker.pushManager.getSubscription();
        if(!current())throw Error();
        const key=applicationKey(status.publicKey);
        if(previous){
          const priorKey=new Uint8Array(previous.options?.applicationServerKey);
          if(priorKey.length!==key.length||!priorKey.every((v,i)=>v===key[i]))throw Error();
        }else added=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        if(!current()||Notification.permission!=='granted')throw Error();
        set(await request({action:'subscribe',consent:true,subscription:(previous||added).toJSON(),schedule:schedule()}));
        say('Background alerts enabled for this signed-in session.');
      }
    }catch{
      if(added)await added.unsubscribe().catch(()=>{});
      say('Could not confirm enrollment. Check browser permission and administrator configuration.');
    }finally{active.current=false;wait(false);confirm(false);}
  }
  if(!status)return notice?<p role="status">{notice}</p>:null;
  if(!status.available&&!status.active)return <small>Background push is disabled by the administrator.</small>;
  const partial=!!status.schedule?.start!==!!status.schedule?.end;
  return <div className="desk-background-push">
    <strong>Background setup alerts</strong>
    <p>Receive a generic notice for new server-monitored setup confirmations and invalidations. Setup monitoring must be on. Delivery depends on browser support and may be delayed.</p>
    {!status.active&&supported&&<label><input type="checkbox" disabled={busy} checked={consent} onChange={event=>confirm(event.target.checked)}/>
      Allow this device and share its push subscription and quiet schedule with the desk. Your browser’s push service can see delivery timing. Alerts can appear on the lock screen.</label>}
    {!supported&&!status.active?<p>This browser cannot enable background push here.</p>:
      <button type="button" className="text-button" disabled={busy||!status.active&&!consent} onClick={change}>
        {status.active?'Revoke background alerts':'Enable background alerts'}</button>}
    {status.active&&<p>{status.available?'Enrolled':'Delivery disabled'} · {status.schedule?.zone} · {!status.schedule?'Paused. Revoke and enroll again to repair the schedule.':partial?'Paused until both quiet times are set':'Follows saved quiet hours and temporary mute.'}
      {status.result==='failed'?' Last delivery failed.':''} Signing out or revoking this session removes enrollment.</p>}
    {notice&&<p role="status">{notice}</p>}
  </div>;
}
