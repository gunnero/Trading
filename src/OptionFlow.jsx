import {FlowView} from './FlowView';
import {PrintStudy,filtered} from './PrintStudy';
import {observedActivity} from './data/activity-records.mjs';
import {marketDay} from './data/calendar.mjs';
import {VolumePace} from './VolumePace';
import {useEffect,useRef,useState} from 'react';
import {readView,writeView} from './useDeskView';
import {createPortal} from 'react-dom';
import {CaretRight,Bell,X} from '@phosphor-icons/react';
import {useDisplayTime} from './DisplayTime';
import {optionRequest} from './useOptionChain';
import {activeContracts,totals,volumeChanges,windowActivity} from './data/option-flow.mjs';
import {chainClock,contractLabel} from './data/option-chain.mjs';

const dollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format;
const number=new Intl.NumberFormat('en-US').format;
const printFilters='Single-leg, ask-side trades only · Out of the money · $45,000+ premium per trade · Volume above open interest';

function ActivitySide({right,activity,inspect}){
  const calls=right==='C',contracts=activity.filter(c=>c.right===right);
  // Both sides use the largest volume in the same, volume-sorted window.
  const peak=activity[0].volume;
  return <div className={calls?'oc-calls':'oc-puts'} role="group" aria-label={calls?'Calls':'Puts'}>
    <div className="oc-activity-row oc-activity-head">
      <strong>{calls?'Call':'Put'} strike</strong><span>Volume</span><span>Open interest</span>
    </div>
    {contracts.length?contracts.map(c=><button key={c.key} className="oc-activity-row" type="button"
      aria-label={`Inspect ${contractLabel(c)}, volume ${number(c.volume)}, open interest ${number(c.oi)}`}
      onClick={()=>inspect(c)}>
      <strong>${c.strike}</strong>
      <span className="oc-volume">
        <span aria-hidden="true"><i style={{width:100*c.volume/peak+'%'}}/></span>
        {number(c.volume)}
      </span>
      <span>{number(c.oi)}</span>
      <CaretRight aria-hidden="true" size={14}/>
    </button>):<p className="muted">No matching {calls?'calls':'puts'}.</p>}
  </div>;
}

const alertKey='trading-desk.volume-alerts.v1';
function VolumeAlerts({activity,now,inspect}){
  const [enabled,setEnabled]=useState(()=>readView(alertKey)===true);
  const [events,setEvents]=useState([]);
  const samples=useRef(new Map());
  const {clockTime,zoneLabel}=useDisplayTime();
  useEffect(()=>{
    function reset(){samples.current.clear();setEvents([]);}
    if(!enabled){reset();return;}
    document.addEventListener('visibilitychange',reset);
    return ()=>document.removeEventListener('visibilitychange',reset);
  },[enabled]);
  useEffect(()=>{
    if(!enabled||document.hidden)return;
    const {samples:next,alerts}=volumeChanges(samples.current,activity,now);
    samples.current=next;
    if(alerts.length)setEvents(old=>[...alerts,...old.filter(e=>!alerts.some(a=>a.key===e.key))].slice(0,18));
  },[enabled,activity,now]);
  const recent=events.filter(e=>now-e.at<30000&&activity.some(row=>row.key===e.key));
  return <>
    <button type="button" className="oc-date oc-volume-toggle" aria-pressed={enabled}
      onClick={()=>{writeView(alertKey,!enabled);setEnabled(!enabled);}}>
      <Bell size={16} aria-hidden="true"/> Volume alerts · {enabled?'On':'Off'}
    </button>
    {enabled&&<small>Watching visible matches for a rise of at least 1,000 contracts and 20% within 5 minutes. One alert per contract per 5 minutes.</small>}
    {enabled&&recent.length>0&&createPortal(<aside className="oc-volume-alert" aria-label="Volume alerts">
      <div className="oc-line"><strong>Unusual volume increase</strong>
        <button aria-label="Dismiss volume alerts" onClick={()=>setEvents([])}><X size={18}/></button></div>
      <div role="status">{recent.map(event=>{
        const row=activity.find(c=>c.key===event.key);
        return <button key={row.key} onClick={()=>{inspect(row);setEvents(old=>old.filter(e=>e.key!==row.key));}}>
          <strong>{contractLabel(row)} · +{number(event.delta)} (+{event.percent}%)</strong>
          <span>Expires {row.expiry} · {clockTime(event.at,true)} {zoneLabel}</span>
        </button>;
      })}</div>
    </aside>,document.body)}
  </>;
}

function Connection({flow,refresh}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(event){
    event.preventDefault();
    const form=event.currentTarget;
    const input=flow.connected?{disconnect:true}:{token:form.elements.apiToken.value.trim()};
    form.reset();
    setBusy(true);setError('');
    try{
      await optionRequest('flow',new AbortController().signal,input);
      refresh();
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  return <form onSubmit={submit}>
    {flow.connected?<button className="text-button" disabled={busy}>Disconnect Unusual Whales</button>:
      <details><summary>Connect Unusual Whales</summary>
        <small>{printFilters}</small>
        <small>Requires option trades API access. Connecting sends eligible watchlist tickers, SPY and QQQ to Unusual Whales. The server keeps the token in memory until disconnect or restart.</small>
        <div className="oc-actions">
          <input aria-label="Unusual Whales API token" name="apiToken" type="password" autoComplete="off" required maxLength={2048} placeholder="API token"/>
          <button className="button secondary" disabled={busy}>Connect</button>
        </div>
      </details>}
    {error&&<p role="alert">{error}</p>}
  </form>;
}

function WindowComparison({chain,now,inspect}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const summary=windowActivity(chain,now);
  if(!chain.window?.length)return null;
  return <section className="oc-box oc-comparison" aria-label="Calls vs puts">
    <div className="oc-line">
      <h2>Calls vs puts</h2>
      <span className="muted">IBKR · {chain.symbol} · Expires {chain.expiry} · Displayed strikes</span>
    </div>
    {!summary?<p className="muted">Comparison unavailable without a current live window.</p>:
      <div className="oc-splits">{[['volume','Volume'],['oi','Open interest']].map(([field,label])=>{
        const data=summary[field];
        if(!data)return <div key={field}><h3>{label}</h3><p className="muted">No fresh call and put pairs.</p></div>;
        const {calls,puts,count,oldest}=data,total=calls+puts;
        const share=total?100*calls/total:0;
        const percent=Math.round(share*10)/10;
        return <div key={field}>
          <div className="oc-line"><h3>{label}</h3><small>{count}/{summary.size} paired strikes</small></div>
          <div className="oc-line oc-counts">
            <span><b className="green">Calls</b> {number(calls)} {total>0&&<small>({percent}%)</small>}</span>
            <span><b className="red">Puts</b> {number(puts)} {total>0&&<small>({number(100-percent)}%)</small>}</span>
          </div>
          <div className="oc-split-bar" aria-hidden="true">{total>0&&<>
            <i style={{width:share+'%'}}/><i style={{width:100-share+'%'}}/></>}</div>
          <small>Oldest reading received {clockTime(oldest,true)} {zoneLabel}</small>
        </div>;
      })}</div>}
    <VolumePace key={[chain.listing,chain.symbol,chain.expiry,chain.window].join('/')} chain={chain} now={now} inspect={inspect}/>
  </section>;
}

export function OptionFlow({analysis,flow,refresh,chain,now,inspect,review}){
  const {clockTime,journalStamp,zoneLabel}=useDisplayTime();
  const activity=activeContracts(chain,now);
  useEffect(()=>{
    if(!document.hidden&&activity.length&&marketDay(chain.at)===marketDay(now)){
      observedActivity(marketDay(chain.at),activity,chain.at);
    }
  },[chain]);
  const [scope,setScope]=useState('all');
  const current=chain.listing||chain.symbol;
  const [filters,change]=useState({});
  const sample=(flow.rows||[]).filter(r=>scope==='all'||r.key===current);
  const rows=filtered(sample,filters);
  const {premium,count}=totals(rows);
  const stockCutoff=chainClock(now,'stock').first,fundCutoff=chainClock(now).first;
  return <>
  {analysis?<FlowView {...analysis} chain={chain} flow={flow} now={now} inspect={inspect}/>:
    <WindowComparison chain={chain} now={now} inspect={inspect}/>}
  <section className="oc-box oc-flow" aria-label={analysis?'Watchlist prints':'Unusual options activity'}>
    {!analysis&&<div>
      <div className="oc-line">
        <h2>Unusual options activity</h2>
        <span className="muted">IBKR{chain.symbol&&<> · <strong>{chain.symbol}</strong></>}{chain.expiry&&' · Expires '+chain.expiry}</span>
      </div>
      <div className="oc-line oc-activity-description">
        <p>Out-of-the-money contracts with volume above open interest.</p>
        <VolumeAlerts key={[current,chain.expiry,chain.clock?.today,chain.window].join('/')} activity={activity} now={now} inspect={inspect}/>
      </div>
      {activity.length?<div className="oc-activity">
        {['C','P'].map(right=><ActivitySide key={right} right={right} activity={activity} inspect={inspect}/>)}
      </div>:<p>No verified matches in the current live window.</p>}
      <small>Only readings received in the last 5 minutes qualify. Totals don’t show individual trades or direction.</small>
    </div>}
    <div>
      <div className="oc-line">
        <h3>Unusual Whales · Watchlist prints</h3>
        <Connection flow={flow} refresh={refresh}/>
      </div>
      {flow.status==='ready'?<>
        <div className="oc-line">
          <small>{flow.day&&flow.day+' NY · '}Latest {flow.limited?'500':'matching'} trades · checked {journalStamp(flow.at)} {zoneLabel}{now-flow.at>120000?' · Cached / old':''}</small>
          <select value={scope} onChange={e=>setScope(e.target.value)} aria-label="Trade filter">
            <option value="all">Watchlist + SPY / QQQ</option><option value="selected">{chain.symbol||'Selected ticker'}</option>
          </select>
        </div>
        <small>{printFilters}</small>
        <PrintStudy sample={sample} filters={filters} change={change} rows={rows}/>
        <small>Prints can be delayed and don’t establish opening intent or direction. Repeats share the same ticker, expiry, strike and side.</small>
        {rows.length?<><div className="oc-actions">
          <strong>{rows.length} prints</strong>
          <strong className="green">Calls {dollars(premium.C)}</strong>
          <strong className="red">Puts {dollars(premium.P)}</strong>
        </div>
        <div className="oc-prints">{rows.map((r,i)=><div key={i} className="oc-line">
          <div><strong>{contractLabel(r)} · {r.expiry}</strong> {count(r)>1&&<strong className="amber">×{count(r)} prints</strong>}
            <small>{clockTime(r.at,true)} {zoneLabel} · {number(r.size)} contracts {r.execution?.join(' · ')} · Volume {number(r.volume)} · Open interest {number(r.oi)}</small>
          </div>
          <div className="oc-actions"><strong>{dollars(r.premium)}</strong>
            <button className="oc-date" disabled={r.expiry<(['SPY','QQQ'].includes(r.symbol)?fundCutoff:stockCutoff)} onClick={()=>review(r)}>View chain</button>
          </div>
        </div>)}</div></>:<small>No matching prints in this sample.</small>}
      </>:<small>{flow.message||(flow.status==='loading'?'Checking trade feed…':'Trade feed disconnected. Connect to see individual trades and premium totals.')}</small>}
    </div>
  </section></>;
}
