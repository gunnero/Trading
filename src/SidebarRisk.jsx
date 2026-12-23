import {OptionRisk} from './OptionRisk';
import {createContext,useContext,useEffect,useMemo,useState,useId} from 'react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {marketDay} from './data/calendar.mjs';
import {dailyRisk,ruleGroups,ruleLimits,reminders} from './data/day-recap.mjs';
import {money} from './data/journal.mjs';
import {readView} from './useDeskView';
import {visiblePoll} from './visiblePoll';

const key='trading-desk.risk-limits.v1';
const RiskContext=createContext(null);
export function RiskProvider({trades,children}){
  const {clockTime,clockStamp,zoneLabel}=useDisplayTime();
  const [now,tick]=useState(Date.now),[feed,setFeed]=useState(null);
  const [limits,setLimits]=useState(()=>ruleLimits(readView(key)));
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
    const change=e=>setLimits(ruleLimits(e.detail||readView(key)));
    window.addEventListener('desk-risk-change',change);
    window.addEventListener('storage',change);
    return ()=>{stop();life.abort();window.removeEventListener('desk-risk-change',change);window.removeEventListener('storage',change);};
  },[]);
  useEffect(()=>{
    if(!limits.cooldown)return;
    const timer=setInterval(()=>{if(!document.hidden)tick(Date.now());},10000);
    return ()=>clearInterval(timer);
  },[limits.cooldown]);
  const day=marketDay(now);
  const local=useMemo(()=>ruleGroups(day,trades||[],[]),[day,trades]);
  const remote=feed?.day===day?feed.groups:[];
  const sync=feed?.lastSuccess?new Date(feed.lastSuccess).getTime():NaN;
  const issue=feed?.incomplete||feed===false||feed&&feed.day!==day||feed?.state==='error'||feed?.state==='attention';
  const incomplete=issue||!feed?.configured||!Number.isFinite(sync)||sync>now+1000||now-sync>1800000||marketDay(sync)!==day;
  const groups=[...remote,...local].map(group=>({...group,...dailyRisk(group.stats,limits),...reminders(group.stats,limits,now),
    ...(incomplete&&remote.includes(group)&&{distance:null})}));
  const status=feed===null?'Checking IBKR…':issue?'IBKR · Check sync':!feed?.configured?'IBKR disconnected':
    !Number.isFinite(sync)?'IBKR · No sync yet':'IBKR '+(now-sync>30*60000?'old · ':'')+(marketDay(sync)===day?clockTime(sync):clockStamp(sync))+' '+zoneLabel;
  return <RiskContext.Provider value={{status,issue,sync,now,groups,limits}}>{children}</RiskContext.Provider>;
}

export function RiskOverview({proposed,revision}){
  const risk=useContext(RiskContext);
  if(!risk)return null;
  const {groups,limits,status}=risk;
  return <section className="risk-review">
    <strong>Daily limits · USD</strong> <small>{status}</small>
    <p>Loss {limits.loss??'—'} · Entries {limits.entries??'—'} · Closes {limits.closes??'—'} · Loss streak {limits.streak??'—'} · Cooldown {limits.cooldown??'—'} min</p>
    {!groups.length&&<small>No account activity available for today.</small>}
    {groups.map((g,i)=>{
      const flags=[g.hit&&'Loss limit reached',g.closeLimit&&'Close limit reached',g.entryLimit&&'Entry limit reached',
        g.streakLimit&&'Loss streak reached',g.minutes>0&&g.minutes+'m cooldown',
        g.distance!=null&&proposed>0&&proposed>g.distance&&'Planned stop exceeds remaining limit'].filter(Boolean);
      return <div key={i}>{g.source} · {g.account} · Net {g.stats.net==null?'—':money(g.stats.net)} · Distance to loss limit {g.distance==null?'—':money(g.distance)}
        {flags.length>0&&<b className="amber" role="status"> · {flags.join(' · ')}</b>}</div>;
    })}
    <small>The daily limits above use recorded closes. Open exposure is shown separately.</small>
    <OptionRisk limit={limits.loss} revision={revision}/>
  </section>;
}

export function SidebarRisk({visible,onOpen}){
  const id=useId();
  const {groups,status,issue,now,sync}=useContext(RiskContext);
  const loss=groups.find(g=>g.hit),count=groups.find(g=>g.closeLimit);
  const first=loss||count||groups.find(g=>g.streakLimit||g.entryLimit||g.minutes)||groups.find(g=>g.stats.closed)||groups[0],stats=first?.stats;
  const amount=stats?.closed?stats.net??stats.gross:null;
  const warning=[first?.hit&&'Loss limit reached',first?.closeLimit&&'Max closes reached',
    first?.entryLimit&&'Max entries reached',first?.streakLimit&&'Loss streak reached',
    first?.minutes>0&&'Cooldown · '+first.minutes+'m',first?.stats.closed>0&&first.stats.net===null&&'Fees missing',
    groups.some(g=>g!==first&&(g.hit||g.closeLimit||g.entryLimit||g.streakLimit||g.minutes||g.stats.closed&&g.stats.net===null))&&'Other account alerts'
  ].filter(Boolean).join(' · ');
  return <button className="sidebar-risk" id={id+"-action"} aria-label="Open daily risk" aria-labelledby={[id+"-action",id,id+"-total",first&&id+"-account",warning&&id+"-warning",id+"-status"].filter(Boolean).join(" ")} onClick={onOpen}>
    <span id={id}>Today · {stats?.closed?(stats.net===null?'gross':'net')+' USD':'Closed P/L'}</span>
    <strong id={id+"-total"} className={amount<0?'red':amount>0?'green':''}>{amount===null?'—':visible?money(amount):'Hidden'}</strong>
    {first&&<span id={id+"-account"}>{first.source}{visible&&groups.length>1?' · …'+String(first.account).slice(-3):''}{groups.length>1?' · +'+(groups.length-1)+' more':''}</span>}
    {warning&&<b id={id+"-warning"} className="amber">{warning}</b>}
    <span id={id+"-status"} className={issue||now-sync>30*60000?'amber':''}>{status}</span>
  </button>;
}
