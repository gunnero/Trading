import {createContext,useContext} from 'react';
import {useDisplayTime} from './DisplayTime';

export const RangeContext=createContext(null);
export function BackgroundRange({listing,ranges}){
  const api=useContext(RangeContext);
  if(!api)return null;
  const rules=api.feed?.ranges;
  return <div>
    <small>Background · Yahoo Finance · One new 5m crossing through today’s close. Check the desk for hits. Late or missing bars can miss alerts.</small>
    {api.error&&<p role="alert">{api.error}</p>}
    {ranges.map(({minutes})=>{
      const rule=rules?.find(r=>r.listing===listing&&r.minutes===minutes&&r.state!=='Expired'&&!r.hit);
      return <button className="text-button" key={minutes} disabled={!rules||api.busy} onClick={()=>api.change(rule?
        {action:'range-remove',id:rule.id}:{action:'range-watch',listing,minutes})}>
        {rule?'Cancel':'Watch'} {minutes}m in background
      </button>;
    })}
  </div>;
}

export function RangeInbox(){
  const api=useContext(RangeContext),{clockStamp,zoneLabel}=useDisplayTime();
  const rules=api?.feed?.ranges||[];
  const hits=rules.filter(r=>r.hit),active=rules.filter(r=>!r.hit&&r.state!=='Expired');
  if(!rules.length)return null;
  return <details className="range-inbox" key={hits.length} open={!!hits.length}>
    <summary>Opening ranges · {active.length} armed · {hits.length} triggered{api.error?' · Update unavailable':''}</summary>
    {api.error&&<p role="alert">{api.error}</p>}
    {rules.map(r=><div key={r.id}>
      <strong>{r.listing} · {r.minutes}m</strong>
      {r.hit?<span>{clockStamp(r.hit.at)} {zoneLabel} · Closed {r.hit.side} at ${r.hit.close.toFixed(2)}</span>:<span>{r.date} · {r.state}</span>}
      <button className="text-button" disabled={api.busy} onClick={()=>api.change({action:'range-remove',id:r.id})}>{r.hit?'Dismiss':'Remove'} {r.minutes}m alert</button>
    </div>)}
  </details>;
}
