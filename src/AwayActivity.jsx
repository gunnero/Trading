import {useEffect,useRef,useState} from 'react';
import {X} from '@phosphor-icons/react';
import {awayChanges,liveWindow} from './data/desk-activity.mjs';
import {useDisplayTime} from './DisplayTime';

export function AwayActivity({chain,status}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const latest=useRef(chain),pending=useRef(null);
  const [report,show]=useState(null);
  useEffect(()=>{
    function leave(){
      if(pending.current&&!pending.current.returned)return;
      const left=Date.now(),before=latest.current;
      pending.current=liveWindow(before,left)?{left,before}:null;
      show(null);
    }
    function resume(){
      if(!document.hidden&&pending.current&&!pending.current.returned)pending.current.returned=Date.now();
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
  },[]);
  useEffect(()=>{
    latest.current=chain;
    const item=pending.current,now=Date.now();
    if(!item?.returned||document.hidden||chain===item.before)return;
    if(now-item.returned>30000||item.returned-item.left<5000){pending.current=null;return;}
    const result=awayChanges(item.before,chain,item.left,item.returned,now);
    if(result){
      show(result);
      // Wait for the first comparable contracts if only the underlying arrived.
      if(result.moves.length)pending.current=null;
    }
  },[chain]);
  useEffect(()=>{
    if(!report)return;
    const timer=setTimeout(()=>show(null),45000);
    return ()=>clearTimeout(timer);
  },[report]);
  if(!report)return null;
  const {moves,change,seconds,symbol,expiry,at}=report;
  const row=m=><p key={m.key}>${m.strike} {m.right==='C'?'Call':'Put'} <b>+{m.delta.toLocaleString('en-US')} contracts</b></p>;
  return <aside className="oc-volume-alert oc-away" aria-label="While you were away">
    <div className="oc-line"><strong>While you were away · {seconds<60?seconds+'s':Math.round(seconds/60)+' min'}</strong>
      <button aria-label="Dismiss activity summary" onClick={()=>{pending.current=null;show(null);}}><X size={18}/></button></div>
    <div role="status">
      <strong>{symbol}{change!==null&&' '+(change<0?'−':'+')+'$'+Math.abs(change).toFixed(2)}</strong> · {expiry}
      {moves.slice(0,3).map(row)}
    </div>
    {moves.length>3&&<details><summary>{moves.length-3} more changes</summary>{moves.slice(3).map(row)}</details>}
    <small>IBKR · {status} · Compared at {clockTime(at,true)} {zoneLabel}</small>
  </aside>;
}
