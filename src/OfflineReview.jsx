import {useEffect,useMemo,useState} from 'react';
import {levelSnapshots} from './data/level-history.mjs';
import {useDisplayTime} from './DisplayTime';
import './offline-review.css';

export function reviewRows(tab,saved,ibkr,journalStamp){
  return tab==='Levels'?levelSnapshots(saved).map(s=>[s.date,s.levelText]):
      tab==='Plans'?saved.plans.map(p=>[
        [p.sessionDate,p.symbol,p.strategy,p.priceMode==='sample'?'Sample':''].filter(Boolean).join(' · '),
        [p.scenarioTitle,'Expires '+p.expiration,p.thesis,p.notes].filter(Boolean).join('\n')
      ]):(tab==='IBKR'?ibkr?.trades:saved.journal?.trades)?.map(t=>[
        [journalStamp(t.entryAt),t.symbol,t.strike,t.optionType].join(' · '),
        [t.firm+' · '+t.account,t.position+' × '+t.quantity+' · '+t.expiration,
          'Entry '+t.entryPrice+(t.exitAt?' · Exit '+t.exitPrice:' · No saved exit'),t.notes].filter(Boolean).join('\n')
      ])||[];
}

function Records({snapshot}){
  const {saved,at,ibkr}=snapshot;
  const [tab,select]=useState('Journal'),[search,filter]=useState(''),[limit,more]=useState(25);
  const {journalStamp,zoneLabel}=useDisplayTime();
  const rows=useMemo(()=>{
    const records=reviewRows(tab,saved,ibkr,journalStamp);
    const term=search.trim().toLowerCase();
    return records.filter(row=>!term||row.join(' ').toLowerCase().includes(term));
  },[tab,saved,ibkr,search,journalStamp]);
  return <div className="offline-records">
    <p>Read-only · Last saved workspace in this tab · {journalStamp(at)} {zoneLabel}</p>
    <div className="offline-tabs">{['Journal','Plans','Levels','IBKR'].map(name=>
      <button type="button" className="button" key={name} aria-pressed={tab===name}
        onClick={()=>{select(name);more(25);filter('');}}>{name}</button>)}</div>
    {tab==='IBKR'&&<p>{ibkr?'IBKR journal loaded '+journalStamp(ibkr.at)+' '+zoneLabel:
      'Open the IBKR journal while connected to review its records here.'}</p>}
    <input type="search" aria-label="Search saved records" placeholder="Search saved records" value={search} onChange={e=>{filter(e.target.value);more(25);}}/>
    <p>{rows.length} saved {rows.length===1?'record':'records'}</p>
    {rows.slice(0,limit).map(([title,detail],i)=><details key={tab+search+i}>
      <summary>{title}</summary><p>{detail}</p>
    </details>)}
    {rows.length>limit&&<button className="button" onClick={()=>more(limit+25)}>Show more</button>}
  </div>;
}

export function OfflineReview({workspace}){
  const [offline,setOffline]=useState(()=>!navigator.onLine);
  const [snapshot,show]=useState(null);
  useEffect(()=>{
    const update=()=>setOffline(!navigator.onLine);
    window.addEventListener('online',update);
    window.addEventListener('offline',update);
    return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  if(!offline&&!snapshot)return null;
  return <aside className="offline-review" aria-label="Offline review">
    <div><strong role="status">{offline?'Offline · Live data unavailable':'Back online · Saved copy'}</strong>
      <button type="button" className="button" aria-expanded={!!snapshot}
        onClick={()=>show(snapshot?null:workspace.savedReview())}>{snapshot?'Close review':'Review saved records'}</button>
    </div>
    {snapshot&&<Records snapshot={snapshot}/>}
  </aside>;
}
