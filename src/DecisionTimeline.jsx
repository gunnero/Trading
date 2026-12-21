import {useRecords} from './useRecapRecords';
import {useContext,useState} from 'react';
import {RangeContext} from './RangeAlerts';
import {useDisplayTime} from './DisplayTime';
import {readView} from './useDeskView';
import {decisionEvents} from './data/decision-events.mjs';

const valid=data=>Array.isArray(data?.selections)&&Array.isArray(data?.matched);
const validMessages=data=>Array.isArray(data?.messages);
const validChat=data=>Array.isArray(data?.chat?.turns);
function SavedMessage({turn}){
  const result=useRecords('/api/desk/chat?id='+encodeURIComponent(turn.id),validChat);
  const item=result?.chat?.turns[turn.index];
  if(!item)return <p>{result===null?'Loading saved reply…':'Reply unavailable.'}</p>;
  const {question,data}=item;
  return <div className="dr-message">
    <strong>{question}</strong>
    {data.answer?.text&&<p>{data.answer.text}</p>}
    {data.contractDelta?.reason&&<small>{data.contractDelta.reason}</small>}
    {(data.sources||[]).map(s=><details key={s.id}>
      <summary>{s.title}</summary>
      <small>{s.source} · {s.message}</small>
      {(s.rows||[]).map((row,i)=><p key={i}>{row.title} · {row.detail}</p>)}
    </details>)}
  </div>;
}
export function DecisionTimeline({day,ibkr,strategy,workspace}){
  const history=useRecords('/api/desk/chats?day='+day,validMessages);
  const [expanded,expand]=useState('');
  const record=useRecords('/api/desk/decisions?day='+day,valid);
  const feed=useContext(RangeContext)?.feed;
  const ranges=feed?.ranges||[];
  const {journalStamp}=useDisplayTime();
  const [filter,choose]=useState('All');
  const [limit,show]=useState(40);
  const local=readView('trading-desk.contract-history.v1');
  const events=decisionEvents(day,{...record,local:Array.isArray(local)?local.filter(r=>typeof r?.label==='string'):[],
    ranges,workspace,messages:history?.messages,losses:feed?.alerts,strategy:strategy?.rows||[],trades:ibkr?.journal?.trades||[]});
  const visible=events.filter(e=>filter==='All'||e.kind===filter);
  return <section>
    <h3>Decision timeline · {visible.length}</h3>
    <p>Saved Ask DESK messages, setups, selections, plans, alerts and executions in time order. Journal and IBKR records can overlap. One prior plan means a single earlier match on contract and side. Intent is unknown.</p>
    <div className="dr-controls">
      <label>Event type<select aria-label="Event type" value={filter} onChange={e=>{choose(e.target.value);show(40);}}>
        {['All','Ask DESK','Setup','Invalidation','Selected','Plan','Alert','Journal','IBKR'].map(k=><option key={k}>{k}</option>)}
      </select></label>
    </div>
    {!history&&<small>{history===null?'Loading Ask DESK history…':'Ask DESK history unavailable.'}</small>}
    {history?.truncated&&<small>Latest 1,000 saved messages for this day.</small>}
    {strategy?.truncated&&<small>Setup history limited to 1,000 records.</small>}
    {record===null&&<p>Reading saved decisions…</p>}
    {!strategy&&<small>Setup history unavailable or loading.</small>}
    {record===false&&<p role="alert">Selection, plan and background contract records unavailable.</p>}
    {visible.slice(0,limit).map((r,i)=>{
      const id=r.turn&&r.turn.id+'-'+r.turn.index;
      return <div key={id||i}><div className="dr-row">
      <div><strong>{journalStamp(r.at)} · {r.kind}</strong><small>{r.label}</small></div>
      <div>{r.detail}{id&&<div><button className="text-button" aria-expanded={expanded===id}
        onClick={()=>expand(expanded===id?'':id)}>{expanded===id?'Hide reply':'Review message'}</button></div>}</div>
    </div>
    {id&&expanded===id&&<SavedMessage turn={r.turn}/>}</div>})}
    {visible.length>limit&&<button className="text-button" onClick={()=>show(limit+40)}>Show more events</button>}
    {record&&history&&strategy&&ibkr!==null&&!visible.length&&<p>No matching events recorded.</p>}
    <small>Partial history · Latest 1,000 verified selections, retained plans, dated messages and alerts, including the last 50 setup notifications. Browser alerts are local. Reloading a saved selection creates no event.</small>
  </section>;
}
