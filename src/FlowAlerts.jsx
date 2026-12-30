import {useEffect,useRef,useState} from 'react';
import {readView,writeView} from './useDeskView';
import {triggers} from './data/flow-review.mjs';
import {deviceNotice} from './device-notices';

const key='desk.flow.rules.v1',dedup='desk.flow.sent.v1';
const choices={
  minutes:['Window (min)',1,5,15,30],rise:['Extra contracts',100,500,1000,5000],
  multiple:['Zone volume / OI',2,5,10],shift:['P/C change',0.1,0.25,0.5,1],
  cooldown:['Cooldown (min)',5,15,30,60]
};
export function useFlowRules(){
  return useState(()=>{
    const saved=readView(key);
    const config={minutes:5,rise:1000,multiple:2,shift:0.25,cooldown:15,enabled:saved?.enabled===true};
    for(const [name,values] of Object.entries(choices))
      if(values.slice(1).includes(saved?.[name]))config[name]=saved[name];
    return config;
  });
}
export function FlowAlerts({config,update,frame,listing,delta,speed,activity,notify}){
  const last=useRef(new Set());
  const seen=useRef({});
  useEffect(()=>{
    if(!config.enabled||!frame||document.hidden){last.current.clear();return;}
    if(!delta)return;
    const active=new Set(),messages=[];
    const cooldown=config.cooldown*60000;
    const stored=readView(dedup);
    const saved=Object.fromEntries(Object.entries({...seen.current,...stored}).filter(([,at])=>at<=frame.at&&at>frame.at-3600000));
    for(const event of triggers(delta,speed,activity,frame.atm,config)){
      const id=[listing,frame.expiry,event.id].join('/');
      active.add(id);
      if(last.current.has(id)||frame.at-saved[id]<cooldown)continue;
      messages.push(event.text);
      saved[id]=frame.at;
    }
    last.current=active;
    if(messages.length){
      seen.current=saved;
      writeView(dedup,saved);
      notify(old=>[{at:frame.at,title:listing+' · '+frame.expiry+' · '+config.minutes+'m',text:messages.join(' · ')},...old].slice(0,20));
      deviceNotice('flow',String(frame.at),'Options activity',frame.at);
    }
  },[frame,config,listing,delta,speed,activity,notify]);
  function set(patch){
    const next={...config,...patch};
    writeView(key,next);update(next);
  }
  return <div className="fv-stack">
    <div><button className="oc-date" aria-pressed={config.enabled} onClick={()=>set({enabled:!config.enabled})}>Flow alerts · {config.enabled?'On':'Off'}</button></div>
    <div className="fv-settings">{Object.entries(choices).map(([name,[label,...values]])=>
      <label key={name}>{label}<select value={config[name]} onChange={e=>set({[name]:+e.target.value})}>
        {values.map(n=><option key={n}>{n}</option>)}
      </select></label>)}</div>
    <small>Watches this visible Flow window only. Alerts cover accelerating calls or puts, a session P/C change, ATM volume, and unusual volume at a confirmed level. Acceleration compares two consecutive windows. Volume thresholds apply to added contracts.</small>
    <small>Find alerts in the bell. Optional device notices follow delivery and quiet settings. Tracking pauses when Desk is hidden.</small>
  </div>;
}
