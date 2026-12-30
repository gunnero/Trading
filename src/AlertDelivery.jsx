import {DevicePush} from './DevicePush';
import {deliveryTypes,deviceNotice} from './device-notices';
import {AlertRules,AlertPresets} from './AlertRules';
import {useState,useEffect,useRef} from 'react';
import {readView,writeView} from './useDeskView';
import {quiet,deliveryStatus} from './data/alert-delivery.mjs';
import {MonitorStatus} from './DeskSetupAlerts';

const deviceKey='desk.delivery.v1';
const settings=()=>readView(deviceKey)||{};
const tones={Bell:740,High:980,Low:380};
let audio;
function unlock(){
  try{
    audio??=new AudioContext();
    audio.resume().catch(()=>{});
  }catch{/* Audio may be unavailable. */}
}
function ring(name){
  if(audio?.state!=='running'||!Object.hasOwn(tones,name))return;
  const voice=audio.createOscillator(),gain=audio.createGain(),start=audio.currentTime;
  voice.frequency.value=tones[name];gain.gain.value=.035;
  gain.gain.exponentialRampToValueAtTime(.0001,start+.4);
  voice.connect(gain).connect(audio.destination);voice.start();voice.stop(start+.41);
}
export function muted(){return quiet(settings(),new Date());}
export function useDelivery(feed,backgroundReady){
  const initial=useRef(null);
  useEffect(()=>{
    function prepare(){if(settings().loss||settings().retest)unlock();}
    window.addEventListener('pointerdown',prepare,{once:true});
    return ()=>window.removeEventListener('pointerdown',prepare);
  },[]);
  useEffect(()=>{
    for(const r of feed?.ranges||[])if(r.hit)deviceNotice('ranges',r.id,'Opening range crossed',r.hit.at);
    if(!feed?.alerts)return;
    const previous=initial.current;
    const newest=feed.alerts.reduce((n,a)=>Math.max(n,a.sequence||0),0);
    initial.current=Math.max(previous||0,newest);
    if(previous===null||newest<=previous||muted())return;
    const event=feed.alerts.find(a=>a.unread&&a.sequence>previous);
    if(!event)return;
    const at=Date.parse(event.lostAt||event.confirmedAt),now=Date.now();
    if(!(at<=now&&now-at<180000))return;
    const key='desk.delivery.latest';
    if(readView(key)>=newest)return;
    writeView(key,newest);
    const cfg=settings();
    ring(event.lostAt?cfg.loss:cfg.retest);
    if(!backgroundReady&&cfg.notify&&window.Notification?.permission==='granted'){
      const title=event.lostAt?'Trading Desk · Setup invalidated':'Trading Desk · Retest confirmed';
      try{new Notification(title,{tag:'desk-'+newest,silent:true});}
      catch{navigator.serviceWorker?.getRegistration().then(worker=>worker?.showNotification(title,{tag:'desk-'+newest,silent:true})).catch(()=>{});}
    }
  },[feed,backgroundReady]);
}

export function Delivery({push,setup,contracts,go,rows,refresh,now}){
  const [cfg,set]=useState(settings),[note,report]=useState('');
  useEffect(()=>{
    const sync=event=>{if(event.key===deviceKey||event.key===null)set(settings());};
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  const save=change=>{
    const next={...settings(),...change};
    writeView(deviceKey,next);
    if(JSON.stringify(readView(deviceKey))!==JSON.stringify(next)){report('Browser storage unavailable. Changes were not saved.');return false;}
    set(next);window.dispatchEvent(new Event('desk-delivery-changed'));return true;
  };
  const count=rows.filter(r=>r.kind!=='Economic'&&Date.now()-r.at<=86400000).length;
  const stats=readView('desk.alert.reviews')||[];
  const reviews=Array.isArray(stats)?stats.filter(s=>Number.isFinite(s?.delay)):[];
  return <details className="alert-settings">
    <summary>Manage monitoring and delivery</summary>
    <MonitorStatus feed={setup.feed}/>
    <div className="record-line">
      <button className="text-button" disabled={!setup.feed||setup.busy} onClick={()=>setup.change({action:setup.feed?.enabled?'disable':'enable'})}>{setup.feed?.enabled?'Pause':'Enable'} setup alerts</button>
      {[['ask/alerts','Setups'],['options','Contracts and levels'],['portfolio/insights/alerts','Portfolio'],['markets/calendar','Events'],['markets/earnings','Earnings']].map(([route,title])=><button key={route} className="text-button" onClick={()=>go(route)}>{title}</button>)}
    </div>
    <AlertRules now={now} contracts={contracts} setup={setup} refresh={refresh}/>
    <p>Browser contract rules require live quotes in the visible chain. Sounds and browser notifications here require an open desk. Background setup alerts are configured separately below.</p>
    <p role="status"><strong>{deliveryStatus(cfg,new Date())}</strong> · Device time</p>
    <div className="record-line">
      {['retest','loss'].map(key=><label key={key}>{key==='loss'?'Invalidation':'Retest'} sound <select value={cfg[key]||'Off'} onChange={e=>{unlock();save({[key]:e.target.value});if(!muted())ring(e.target.value);}}>
        {['Off',...Object.keys(tones)].map(t=><option key={t}>{t}</option>)}
      </select></label>)}
      {['start','end'].map(key=><label key={key}>Quiet {key} <input type="time" value={cfg[key]||''} onChange={e=>save({[key]:e.target.value})}/></label>)}
      <button className="text-button" onClick={()=>save({muteUntil:cfg.muteUntil>Date.now()?0:Date.now()+3600000})}>{cfg.muteUntil>Date.now()?'End temporary mute':'Mute for 1 hour'}</button>
      <button className="text-button" onClick={async()=>{
        if(cfg.notify){if(save({notify:false,flow:false,contracts:false,prices:false,reminders:false,ranges:false}))report('');return;}
        try{
          if(!window.Notification||await Notification.requestPermission()!=='granted')throw Error();
          if(save({notify:true}))report('Enabled on this device while the desk is open.');
        }catch{report('Browser notifications blocked or unsupported.');}
      }}>{cfg.notify?'Disable':'Enable'} setup notifications</button>
    </div>
    {cfg.notify&&<div className="record-line">{Object.entries(deliveryTypes).map(([key,label])=>
      <label key={key}><input type="checkbox" checked={cfg[key]===true} onChange={e=>save({[key]:e.target.checked})}/>{label}</label>)}</div>}
    {cfg.notify&&<p>Only while the desk is open. Contract delivery requires the chain, compact monitor or notification center to receive the event. Background tabs can pause. Background setup alerts have separate controls below.</p>}
    <p role="status">{note} Matching start and end times turn quiet hours off. Muting silences optional notifications and sounds on this device. On-screen warnings remain visible.</p>
    <DevicePush push={push}/>
    <AlertPresets kind="Delivery" capture={()=>({retest:cfg.retest||'Off',loss:cfg.loss||'Off',start:cfg.start||'',end:cfg.end||''})}
      apply={({retest,loss,start,end})=>{
        if(![retest,loss].every(t=>t==='Off'||Object.hasOwn(tones,t))||![start,end].every(v=>v===''||/^([01]\d|2[0-3]):[0-5]\d$/.test(v)))return false;
        unlock();return save({retest,loss,start,end});
      }}/>
    <small>Delivery templates save the sound choices and quiet hours only.</small>
    <p>{count} alerts in the available last 24 hours · {reviews.length} opens on this device
      {reviews.length>0&&' · '+Math.round(reviews.reduce((sum,row)=>sum+row.delay,0)/reviews.length/60000)+' min average delay · '+reviews.filter(r=>r.useful).length+' marked useful'}</p>
    {!!reviews.length&&<button className="text-button" onClick={()=>{writeView('desk.alert.reviews',[{...reviews[0],useful:!reviews[0].useful},...reviews.slice(1)]);set({...cfg});}}>{reviews[0].useful?'Undo useful rating':'Mark last opened alert useful'}</button>}
  </details>;
}
export function recordOpen(row){
  if(row.kind==='Economic'||row.at>Date.now())return;
  const stats=readView('desk.alert.reviews');
  writeView('desk.alert.reviews',[{delay:Date.now()-row.at},...Array.isArray(stats)?stats:[]].slice(0,100));
}
