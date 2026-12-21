import {useRecords} from './useRecapRecords';
import {useContext,useState} from 'react';
import {RangeContext} from './RangeAlerts';
import {useDisplayTime} from './DisplayTime';
import {readView} from './useDeskView';
import {decisionEvents} from './data/decision-events.mjs';

const valid=data=>Array.isArray(data?.selections)&&Array.isArray(data?.matched);
export function DecisionTimeline({day,ibkr,strategy}){
  const record=useRecords('/api/desk/decisions?day='+day,valid);
  const ranges=useContext(RangeContext)?.feed?.ranges||[];
  const {clockTime}=useDisplayTime();
  const [filter,choose]=useState('All');
  const [limit,show]=useState(40);
  const local=readView('trading-desk.contract-history.v1');
  const events=decisionEvents(day,{...record,local:Array.isArray(local)?local.filter(r=>typeof r?.label==='string'):[],
    ranges,strategy:strategy?.rows||[],trades:ibkr?.journal?.trades||[]});
  const visible=events.filter(e=>filter==='All'||e.kind===filter);
  return <section>
    <h3>Decision timeline · {visible.length}</h3>
    <p>Confirmed setups, explicit contract selections, saved plans, observed alerts and synced fills. One prior plan means a single earlier match on contract and side. Intent is unknown.</p>
    <div className="dr-controls">
      <label>Event type<select aria-label="Event type" value={filter} onChange={e=>{choose(e.target.value);show(40);}}>
        {['All','Setup','Selected','Plan','Alert','IBKR'].map(k=><option key={k}>{k}</option>)}
      </select></label>
    </div>
    {record===null&&<p>Reading saved decisions…</p>}
    {!strategy&&<small>Setup history unavailable or loading.</small>}
    {record===false&&<p role="alert">Selection, plan and background contract records unavailable.</p>}
    {visible.slice(0,limit).map((r,i)=><div className="dr-row" key={i}>
      <div><strong>{clockTime(r.at,true)} · {r.kind}</strong><small>{r.label}</small></div>
      <div>{r.detail}</div>
    </div>)}
    {visible.length>limit&&<button className="text-button" onClick={()=>show(limit+40)}>Show more events</button>}
    {record&&ibkr!==null&&!visible.length&&<p>No matching events recorded.</p>}
    <small>Partial history · Latest 1,000 verified selections, retained plans and alerts. Browser alerts are local. Reloading a saved selection creates no event.</small>
  </section>;
}
