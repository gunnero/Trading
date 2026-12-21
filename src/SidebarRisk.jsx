import {useEffect,useMemo,useState} from 'react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {marketDay} from './data/calendar.mjs';
import {dailyRisk,recapResults,riskLimits} from './data/day-recap.mjs';
import {money} from './data/journal.mjs';
import {readView} from './useDeskView';
import {visiblePoll} from './visiblePoll';

const key='trading-desk.risk-limits.v1';
export function SidebarRisk({trades,visible,onOpen}){
  const {clockTime,clockStamp,zoneLabel}=useDisplayTime();
  const [now,tick]=useState(Date.now),[feed,setFeed]=useState(null);
  const [limits,setLimits]=useState(()=>riskLimits(readView(key)));
  useEffect(()=>{
    const life=new AbortController();
    let busy=false;
    async function load(){
      if(busy)return;
      busy=true;
      tick(Date.now());
      try{
        const response=await apiFetch('/api/journal/ibkr/day',{signal:AbortSignal.any([life.signal,AbortSignal.timeout(15000)])});
        const data=await response.json();
        if(!response.ok||!Array.isArray(data.groups))throw Error();
        if(!life.signal.aborted)setFeed(data);
      }catch{if(!life.signal.aborted)setFeed(false);}
      finally{busy=false;}
    }
    const stop=visiblePoll(load,60000);
    const change=e=>setLimits(riskLimits(e.detail||readView(key)));
    window.addEventListener('desk-risk-change',change);
    window.addEventListener('storage',change);
    return ()=>{stop();life.abort();window.removeEventListener('desk-risk-change',change);window.removeEventListener('storage',change);};
  },[]);
  const day=marketDay(now);
  const local=useMemo(()=>recapResults(day,trades||[],[]),[day,trades]);
  const remote=feed?.day===day?feed.groups:[];
  const groups=[...remote,...local].map(group=>({...group,...dailyRisk(group.stats,limits)}));
  const loss=groups.find(g=>g.hit),count=groups.find(g=>g.closeLimit);
  const first=loss||count||groups[0],stats=first?.stats;
  const amount=stats?.net??stats?.gross;
  const sync=feed?.lastSuccess?new Date(feed.lastSuccess).getTime():NaN;
  const issue=feed===false||feed&&feed.day!==day||feed?.state==='error'||feed?.state==='attention';
  const status=feed===null?'Checking IBKR…':issue?'IBKR · Check sync':!feed?.configured?'IBKR disconnected':
    !Number.isFinite(sync)?'IBKR · No sync yet':'IBKR '+(now-sync>30*60000?'old · ':'')+(marketDay(sync)===day?clockTime(sync):clockStamp(sync))+' '+zoneLabel;
  const warning=[loss&&'Loss limit reached',count&&'Max closes reached',
    groups.some(g=>g.stats.net===null)&&'Fees missing'].filter(Boolean).join(' · ');
  return <button className="sidebar-risk" aria-label="Open daily risk" onClick={onOpen}>
    <span>Today · {stats?(stats.net===null?'gross':'net')+' USD':'Closed P/L'}</span>
    <strong className={amount<0?'red':amount>0?'green':''}>{!stats?'—':visible?money(amount):'Hidden'}</strong>
    {first&&<span>{first.source}{visible&&groups.length>1?' · …'+String(first.account).slice(-3):''}{groups.length>1?' · +'+(groups.length-1)+' more':''}</span>}
    {warning&&<b className="amber">{warning}</b>}
    <span className={issue||now-sync>30*60000?'amber':''}>{status}</span>
  </button>;
}
