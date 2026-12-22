import {useEffect,useState} from 'react';
import {readView,writeView} from './useDeskView';
import {useDisplayTime} from './DisplayTime';
import {tradingDay} from './data/market-session.mjs';
import {releaseItem,calendarFile} from './data/market-research.mjs';
import {reportWindow,earningsMatches} from './data/earnings.mjs';

const key='trading-desk.market-reminders.v1';
function load(){
  const saved=readView(key);
  return Array.isArray(saved)?saved.filter(r=>r?.id&&Number.isFinite(r.start)&&Number.isFinite(r.until)&&typeof r.title==='string'):[];
}
function store(values){
  writeView(key,values);
  window.dispatchEvent(new Event('market-reminders'));
}
function useReminders(){
  const [saved,set]=useState(load);
  useEffect(()=>{
    const change=()=>set(load());
    window.addEventListener('storage',change);window.addEventListener('market-reminders',change);
    return ()=>{window.removeEventListener('storage',change);window.removeEventListener('market-reminders',change);};
  },[]);
  return saved;
}

export function MarketReminders({now}){
  const saved=useReminders();
  const current=saved.filter(r=>now>=r.start&&now<r.until);
  if(!current.length)return null;
  return <aside className="record-line" aria-label="Event reminders" role="status">
    {current.map(r=><span key={r.id}>{r.title} · {r.label} <button className="text-button"
      onClick={()=>store(load().filter(v=>v.id!==r.id))}>Dismiss</button></span>)}
  </aside>;
}

function earningsItem(e){
  const session=tradingDay(e.date);
  return {id:'report-'+e.symbol+'-'+e.date,day:e.date,title:e.symbol+' earnings',note:reportWindow(e.window),
    reference:session.kind==='session'?Date.parse(session.open):null,at:null};
}
export function CatalystList({briefing,watchlist}){
  const {news,calendar,earnings,now}=briefing;
  const {clockStamp,zoneLabel}=useDisplayTime();
  const saved=useReminders().filter(v=>v.until>now);
  const [lead,set]=useState(30),[checked,select]=useState([]),[all,expand]=useState(false);
  const macro=(calendar.data?.events||[]).map(releaseItem).filter(e=>e.day&&!e.cancelled);
  const reports=earningsMatches(earnings.data?.events||[],watchlist).filter(e=>e.watchEntries.length).map(earningsItem);
  const headlines=(news.data?.articles||[]).slice(0,10).map(e=>({id:'news-'+e.url+'-'+e.title,at:Date.parse(e.publishedAt),title:e.title,note:e.publisher,news:true}));
  const rank=e=>e.at??e.reference??Date.parse(e.day);
  const rows=[...macro,...reports,...headlines].sort((a,b)=>rank(a)-rank(b));
  function download(){
    const blob=new Blob([calendarFile(rows.filter(r=>checked.includes(r.id)&&!r.news),now)],{type:'text/calendar'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='desk-calendar.ics';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  return <section className="panel record-panel market-panel">
    <h2>Catalyst timeline</h2>
    <small>Upcoming US events · {calendar.status} · Nasdaq watchlist earnings · {earnings.status} · Yahoo market headlines · {news.status}</small>
    <div className="record-line">
      <button className="button secondary" disabled={!rows.some(e=>checked.includes(e.id))} onClick={download}>Export selected (.ics)</button>
      <label>Remind me before<select value={lead} onChange={e=>set(+e.target.value)}>
        {[5,15,30,60,720,1440].map(n=><option key={n} value={n}>{n} min</option>)}
      </select></label>
    </div>
    <small>On-screen reminders use the schedule saved on this device and require an open desk. Earnings use the regular open as a reference because reporting times are unknown. Times in {zoneLabel}. Verify schedule changes.</small>
    {saved.map(r=><div className="record-line" key={r.id}>{r.title} · {r.label}
      <button className="text-button" onClick={()=>store(saved.filter(x=>x.id!==r.id))}>Cancel reminder</button></div>)}
    <div className="market-timeline">
      {rows.slice(0,all?undefined:24).map(e=>{
        const time=e.at??e.reference;
        const label=Number.isFinite(e.at)?clockStamp(e.at):e.day+' · '+e.note;
        return <div key={e.id}>
          <span>{!e.news&&<input type="checkbox" aria-label={'Export '+e.title+' '+label} checked={checked.includes(e.id)}
            onChange={event=>select(event.target.checked?[...checked,e.id]:checked.filter(id=>id!==e.id))}/>} {label}</span>
          <span><a href={e.news?'#markets/news':e.reference?'#markets/earnings':'#markets/calendar'}>{e.title}</a> {e.at&&<small>{e.note}</small>}</span>
          {time>now&&!e.news&&!saved.some(r=>r.id===e.id)&&<button className="text-button" onClick={()=>store([...saved,
            {id:e.id,title:e.title,start:time-lead*60000,until:time,label:label+' · '+lead+' min before '+(e.at?'release':'open')}])}>Remind</button>}
        </div>;
      })}
    </div>
    {!rows.length&&<p>No dated catalysts available.</p>}
    {rows.length>24&&<button className="text-button" onClick={()=>expand(!all)}>{all?'Show fewer':'Show all '+rows.length}</button>}
  </section>;
}
