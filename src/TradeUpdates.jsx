import {createContext,useContext,useEffect,useRef,useState} from 'react';
import {materialChanges} from './data/active-trade.mjs';
import {useDisplayTime} from './DisplayTime';

export const TradeContext=createContext(null);
export function FollowTrade({item}){
  const monitor=useContext(TradeContext);
  if(!monitor)return null;
  const attached=monitor.active===item.key;
  return <button type="button" className="text-button" disabled={attached}
    onClick={()=>monitor.track(item)}>{attached?'Tracking in Active trade':'Follow in Active trade'}</button>;
}

export function useTradeUpdates(snapshot,setup,checks,now){
  const [updates,set]=useState([]),[enabled,enable]=useState(true);
  const base=useRef(null),last=useRef(null),lastSetup=useRef(null);
  useEffect(()=>{
    const reset=()=>{base.current=null;last.current=null;lastSetup.current=null;};
    reset();
    document.addEventListener('visibilitychange',reset);
    return ()=>document.removeEventListener('visibilitychange',reset);
  },[enabled]);
  const state=checks[0].label==='Waiting'?null:setup.stage==='confirmed'&&checks[1].tone==='pass'?
    setup.direction+' retest confirmed':checks[0].tone==='fail'?checks[0].label:'Awaiting confirmation';
  useEffect(()=>{
    if(!enabled||document.hidden)return;
    const lines=[];
    if(!snapshot||now-last.current>15000)base.current=null;
    if(snapshot){
      const messages=materialChanges(base.current,snapshot);
      if(!base.current||messages.length)base.current=snapshot;
      last.current=now;
      lines.push(...messages);
    }
    const prior=lastSetup.current;
    if(state&&prior?.frame===setup.timeframe&&prior.day===setup.sessionDate&&state!==prior.state)
      lines.push(setup.timeframe+' setup · '+state);
    lastSetup.current=state?{state,frame:setup.timeframe,day:setup.sessionDate}:null;
    if(lines.length)set(old=>[{at:now,text:lines.join(' · ')},...old].slice(0,5));
  },[now,snapshot,state,setup.timeframe,setup.sessionDate,enabled]);
  return {updates,enabled,enable,clear:()=>set([])};
}

export function TradeUpdates({feed}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const {updates,enabled,enable,clear}=feed;
  return <div className="at-updates">
    {!!updates.length&&<div>{updates.map((u,i)=><p key={i}>{clockTime(u.at,true)} {zoneLabel} · {u.text}</p>)}
      <button type="button" className="text-button" onClick={clear}>Clear updates</button></div>}
    <details><summary>Ask DESK updates · {enabled?'On':'Muted'}</summary>
      <label><input type="checkbox" checked={enabled} onChange={e=>enable(e.target.checked)}/> Notify in this panel while visible</label>
      <small>Setup changes, a 5% midpoint move or a spread widening by 2 percentage points since tracking began or the last price alert. Resets on feed gaps and tab switches.</small>
    </details>
  </div>;
}
