import {useState} from 'react';
import {stageLabel,setupSource,compareSetups} from './data/retests.mjs';
import {useDisplayTime} from './DisplayTime';
import {zoneText} from './data/market';

const states={
  Confirmed:['confirmed'],
  Developing:['waiting-retest','retesting'],
  Invalidated:['invalidated'],
  Expired:['expired'],
  'Other patterns':['extended','indicator-conflict','indicators-unavailable']
};

export function OpportunityBoard({scan,onInspect}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const [filter,change]=useState('All');
  const groups=Object.entries(states).map(([title,stages])=>[title,scan.results.filter(r=>stages.includes(r.stage))]);
  const patterns=groups.flatMap(([,rows])=>rows).sort(compareSetups);
  const rows=filter==='All'?patterns:groups.find(([name])=>name===filter)[1];
  return <details className="cross-market">
    <summary><strong>Opportunity board</strong> · {scan.status==='ready'?
      groups[0][1].length+' confirmed · '+groups[1][1].length+' developing':'Checking setups…'}</summary>
    <p>Highest-ranked pattern per instrument · {scan.updatedAt?'Scanned '+clockStamp(scan.updatedAt)+' '+zoneLabel:'Waiting for scan'}
      {scan.refreshing&&' · Refreshing'}. Earlier sessions and delayed prices can appear. Select a row for instrument details.</p>
    <div role="group" aria-label="Filter opportunities" className="board-filters">
      {[['All',patterns],...groups].map(([title,items])=><button type="button" key={title}
        aria-pressed={title===filter} onClick={()=>change(title)}>{title} {items.length}</button>)}
    </div>
    {rows.map(r=><button type="button" key={r.key} className="board-row" onClick={()=>onInspect(r.entry)}>
      <strong>{r.entry.symbol} · {r.timeframe}</strong>
      <span>{stageLabel(r.stage)} · {r.direction}</span>
      <span>{r.zone&&zoneText(r.zone)}</span>
      <span>{setupSource(r)||'Source unavailable'} · {r.sessionDate}</span>
      <small>{r.confirmedAt?'Confirmed':'Break'} {clockStamp(1000*(r.confirmedAt||r.breakAt))} {zoneLabel}</small>
    </button>)}
    {!rows.length&&<p>{scan.status==='ready'?'No matching patterns in the covered instruments.':'Waiting for scan results.'}</p>}
    <p>{scan.results.length-patterns.length} other instruments are waiting for a break, levels or usable data. See Scan details for individual checks.</p>
  </details>;
}
