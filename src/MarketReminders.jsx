import {deviceNotice} from './device-notices';
import {useEffect,useState} from 'react';
import {readView,writeView} from './useDeskView';
import {useDisplayTime} from './DisplayTime';
import {announcementClock} from './data/market-dashboard.mjs';
import {releaseItem,calendarFile} from './data/market-research.mjs';
import {reportWindow,earningsMatches} from './data/earnings.mjs';

const key='trading-desk.market-reminders.v1';
function load(){
  const saved=readView(key);
  return Array.isArray(saved)?saved.filter(r=>typeof r?.id==='string'&&Number.isFinite(r.start)&&Number.isFinite(r.until)&&typeof r.title==='string'):[];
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

const prefsKey=key+'.settings';
function readPreferences(){
  const value=readView(prefsKey);
  return {macro:value?.macro===true,reports:value?.reports===true,
    lead:[5,15,30,60,720,1440].includes(value?.lead)?value.lead:30};
}
export function useReminderSettings(){
  const [settings,set]=useState(readPreferences);
  useEffect(()=>{
    const change=()=>set(readPreferences());
    window.addEventListener('storage',change);
    window.addEventListener('market-reminders',change);
    return ()=>{window.removeEventListener('storage',change);window.removeEventListener('market-reminders',change);};
  },[]);
  return settings;
}

function earningsItem(e){
  return {id:'report-'+e.symbol+'-'+e.date,day:e.date,title:e.symbol+' earnings',note:reportWindow(e.window),
    ...announcementClock(e),at:null,reported:e.status==='reported'};
}
export function MarketReminders({briefing,watchlist}){
  const {now,calendar,earnings}=briefing;
  const {clockStamp,zoneLabel}=useDisplayTime();
  const saved=useReminders(),settings=useReminderSettings();
  const reports=earningsMatches(earnings.data?.events||[],watchlist).filter(e=>e.watchEntries.length).map(earningsItem);
  const macro=(calendar.data?.events||[]).filter(e=>e.impact==='High').map(releaseItem);
  const automatic=[...(settings.reports?reports:[]),...(settings.macro?macro:[])].filter(e=>!e.cancelled&&!e.reported);
  const [silenced,set]=useState(()=>readView(key+'.dismissed')||{});
  const active=new Map();
  for(const e of automatic){
    const at=e.at??e.reference;
    if(at>now&&now>=at-settings.lead*60000&&silenced[e.id]!==at)active.set(e.id,{id:e.id,title:e.title,until:at,
      label:[e.anchor||'Release',clockStamp(at),zoneLabel,'Automatic'].join(' · ')});
  }
  for(const r of saved){
    const report=reports.find(e=>e.id===r.id);
    if(report?.reported||r.id.startsWith('report-')&&!r.anchor&&!report)continue;
    const until=report?.reference??r.until;
    if(now>=until-(r.until-r.start)&&now<until&&silenced[r.id]!==until)
      active.set(r.id,report?{...r,until,start:until-(r.until-r.start),label:[report.anchor,clockStamp(until),zoneLabel].join(' · ')}:r);
  }
  // Retain a day of grace for shifted earnings windows. On-screen notices
  // stay independent of device delivery and permission.
  useEffect(()=>{
    const all=load(),valid=all.filter(r=>r.until+86400000>now);
    if(valid.length!==all.length)store(valid);
  },[now]);
  useEffect(()=>{
    for(const item of active.values()){
      const lead=item.start!=null?item.until-item.start:settings.lead*60000;
      const at=item.until-lead;
      deviceNotice('reminders',String(item.until),'Scheduled market reminder',at);
    }
  },[active,settings.lead]);
  if(!active.size)return null;
  function dismiss(r){
    const next=Object.fromEntries(Object.entries({...silenced,[r.id]:r.until}).filter(([,until])=>until>now).slice(-300));
    set(next);writeView(key+'.dismissed',next);
    if(saved.some(v=>v.id===r.id))store(saved.filter(v=>v.id!==r.id));
  }
  return <aside className="record-line" aria-label="Event reminders" role="status">
    {[...active.values()].map(r=><span key={r.id}>{r.title} · {r.label} <button className="text-button" onClick={()=>dismiss(r)}>Dismiss</button></span>)}
  </aside>;
}

export function CatalystList({briefing,watchlist}){
  const {news,calendar,earnings,now}=briefing;
  const {clockStamp,zoneLabel}=useDisplayTime();
  const saved=useReminders().filter(v=>v.until>now);
  const settings=useReminderSettings();
  const lead=settings.lead,[checked,select]=useState([]),[all,expand]=useState(false);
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
    </div>
    <ReminderControls now={now}/>
    <div className="market-timeline">
      {rows.slice(0,all?undefined:24).map(e=>{
        const time=e.at??e.reference;
        const label=Number.isFinite(e.at)?clockStamp(e.at):e.day+' · '+e.note;
        return <div key={e.id}>
          <span>{!e.news&&<input type="checkbox" aria-label={'Export '+e.title+' '+label} checked={checked.includes(e.id)}
            onChange={event=>select(event.target.checked?[...checked,e.id]:checked.filter(id=>id!==e.id))}/>} {label}</span>
          <span><a href={e.news?'#markets/news':e.reference?'#markets/earnings':'#markets/calendar'}>{e.title}</a> {e.at&&<small>{e.note}</small>}</span>
          {time>now&&!e.news&&!e.reported&&!saved.some(r=>r.id===e.id)&&<button className="text-button" onClick={()=>store([...saved,
            {id:e.id,title:e.title,start:time-lead*60000,until:time,anchor:e.anchor,label:label+' · '+lead+' min before '+(e.anchor||'release')}])}>Remind</button>}
        </div>;
      })}
    </div>
    {!rows.length&&<p>No dated catalysts available.</p>}
    {rows.length>24&&<button className="text-button" onClick={()=>expand(!all)}>{all?'Show fewer':'Show all '+rows.length}</button>}
  </section>;
}

export function ReminderControls({now}){
  const settings=useReminderSettings();
  const saved=useReminders().filter(r=>r.until>now);
  const {zoneLabel}=useDisplayTime();
  const [problem,tell]=useState('');
  function update(patch){
    const next={...settings,...patch};
    writeView(prefsKey,next);
    tell(JSON.stringify(readPreferences())===JSON.stringify(next)?'':'Browser storage unavailable.');
    window.dispatchEvent(new Event('market-reminders'));
  }
  return <>
    <div className="record-line">
      <label>Remind me before<select value={settings.lead} onChange={e=>update({lead:+e.target.value})}>
        {[5,15,30,60,720,1440].map(n=><option key={n} value={n}>{n} min</option>)}
      </select></label>
    </div>
    <div className="record-line">
      <label><span><input type="checkbox" checked={settings.macro} onChange={e=>update({macro:e.target.checked})}/> Auto · High-impact US releases</span></label>
      <label><span><input type="checkbox" checked={settings.reports} onChange={e=>update({reports:e.target.checked})}/> Auto · Watchlist earnings</span></label>
      {problem&&<span role="alert">{problem}</span>}
    </div>
    <small>On-screen reminders run in this open desk. Earnings times are approximate. Premarket and unknown windows use midnight NY at the start of the report date. Other windows use the regular open or close. Verify schedule changes. Display in {zoneLabel}.</small>
    {saved.map(r=><div className="record-line" key={r.id}>{r.title} · {r.label}
      <button className="text-button" onClick={()=>store(load().filter(x=>x.id!==r.id))}>Cancel reminder</button></div>)}
  </>;
}

// The inbox uses the same event identities and earnings anchors as Markets.
// Changing a reminder's lead never changes the published event.
export function EventPicker({now,calendar,earnings,watchlist}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const [selected,choose]=useState(''),[status,say]=useState('');
  const {lead}=useReminderSettings();
  const saved=useReminders();
  const reports=earningsMatches(earnings.data?.events||[],watchlist).filter(e=>e.watchEntries.length).map(earningsItem);
  const rows=[...(calendar.data?.events||[]).map(releaseItem),...reports].filter(e=>!e.cancelled&&!e.reported)
    .map(e=>({...e,time:e.at??e.reference})).filter(e=>e.time>now).sort((a,b)=>a.time-b.time);
  const item=rows.find(e=>e.id===selected);
  const stamp=e=>e.reference?e.day+' · '+e.note:clockStamp(e.time)+' '+zoneLabel;
  function save(){
    if(!item||item.time<=Date.now())return say('Schedule changed. Select a future event.');
    const row={id:item.id,title:item.title,start:item.time-lead*60000,until:item.time,anchor:item.anchor,
      label:stamp(item)+' · '+lead+' min before '+(item.anchor||'release')};
    store([...load().filter(r=>r.id!==row.id),row]);
    say(load().some(r=>r.id===row.id&&r.start===row.start&&r.until===row.until)?'Reminder saved.':'Could not save this reminder in this browser.');
  }
  return <>
    <div className="record-line">
      <label>Upcoming event<select value={item?.id||''} onChange={e=>{choose(e.target.value);say('');}}>
        <option value="">Choose a release or watched report</option>
        {rows.map(e=><option key={e.id} value={e.id}>{stamp(e)} · {e.title}</option>)}
      </select></label>
      <button className="text-button" disabled={!item} onClick={save}>{saved.some(r=>r.id===selected)?'Update':'Add'} reminder · {lead} min</button>
    </div>
    <small>US calendar · {calendar.status} · Watchlist earnings · {earnings.status}</small>
    {status&&<p role="status">{status}</p>}
  </>;
}
