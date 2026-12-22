import {useEffect,useRef,useState} from 'react';
import {X} from '@phosphor-icons/react';
import {useDisplayTime} from './DisplayTime';
import {useZoneRoles} from './ZoneRoles';
import {useOptions} from './useOptionChain';
import {readView} from './useDeskView';
import {contractSnapshot,contractReading} from './data/desk-contract.mjs';
import {matchingInstrument} from './data/market';
import {missedEvents,returnPremium} from './data/return-brief.mjs';

export function useBriefSource(ref,leg,frame,entry){
  useEffect(()=>{
    if(!ref)return;
    ref.current={leg,frame,entry};
    return ()=>{ref.current=null;};
  },[ref,leg,frame,entry]);
}

export function ReturnBrief({source,sheet,alerts,inbox}){
  const [range,set]=useState(null);
  const left=useRef(null);
  useEffect(()=>{
    function leave(){
      if(left.current)return;
      const from=Date.now();
      const {leg,frame,entry}=source.current||{};
      const before=leg&&contractSnapshot(leg,frame,from);
      left.current={from,before:contractReading(before)?before:null,entry};
    }
    function resume(){
      if(document.hidden||!left.current)return;
      const to=Date.now(),prior=left.current;
      left.current=null;
      if(to-prior.from>=5000)set({...prior,to});
    }
    const visibility=()=>document.hidden?leave():resume();
    window.addEventListener('blur',leave);
    window.addEventListener('focus',resume);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{
      window.removeEventListener('blur',leave);
      window.removeEventListener('focus',resume);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[source]);
  return range&&<Brief key={range.to} range={range} source={source} sheet={sheet} alerts={alerts} inbox={inbox} close={()=>set(null)}/>;
}

function Brief({range,source,sheet,alerts,inbox,close}){
  const {from,to,before,entry}=range;
  const {clockTime,zoneLabel}=useDisplayTime();
  const [premium,show]=useState(null);
  const contracts=useOptions('alerts',to,60000);
  const qqq=useZoneRoles(sheet.instruments.QQQ,sheet.date);
  const spy=useZoneRoles(sheet.instruments.SPY,sheet.date);
  const extra=entry&&!['SPY','QQQ'].includes(entry.symbol)?entry:null;
  const other=useZoneRoles(extra&&matchingInstrument(extra,sheet),sheet.date,before?.listing);
  useEffect(()=>{
    const timer=setTimeout(close,90000);
    if(!before)return ()=>clearTimeout(timer);
    const poll=setInterval(()=>{
      const {leg,frame}=source.current||{},now=Date.now();
      if(document.hidden||now-to>30000){clearInterval(poll);return;}
      const row=returnPremium(before,leg&&contractSnapshot(leg,frame,now),to);
      if(row){show(row);clearInterval(poll);}
    },500);
    return ()=>{clearInterval(poll);clearTimeout(timer);};
  },[source,range]);
  const events=missedEvents({from,to,contracts,setup:alerts.feed,roles:[qqq,spy,other],local:readView('trading-desk.contract-history.v1')});
  if(!events.length&&!premium)return null;
  const rows=premium?[premium,...events]:events;
  return <aside className="return-brief" aria-label="Return briefing">
    <header><b>While away · {clockTime(from)}–{clockTime(to)} {zoneLabel}</b>
      <button aria-label="Dismiss return briefing" className="icon-button" onClick={close}><X/></button></header>
    {rows.slice(0,6).map((r,i)=><div key={i}><strong>{r.title}</strong><small>{clockTime(r.at,true)} · {r.detail}</small></div>)}
    <small>Recorded events and latest confirmed level flips only. {before&&!premium?'Premium comparison unavailable. ':''}
      {contracts.status==='error'||alerts.error?'Alert coverage incomplete.':''}</small>
    <button className="text-button" onClick={()=>{close();inbox();}}>Review notifications</button>
  </aside>;
}
