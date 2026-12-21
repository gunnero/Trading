import {useState} from 'react';
import {Modal} from './DeskModal';
import {ibkrLiveHealth,readPassive} from './IbkrLiveConnection';
import {useConnectionStatus} from './useConnectionStatus';
import {useDisplayTime} from './DisplayTime';
import {MonitorStatus} from './DeskSetupAlerts';
import {feedHealth} from './data/feed-health.mjs';
import {contractLabel} from './data/option-chain.mjs';
import './feed-health.css';

export function FeedHealth(props){
  const [open,set]=useState(false);
  return <>
    <button className="button secondary" onClick={()=>set(true)}>Feed health</button>
    {open&&<Diagnostics {...props} close={()=>set(false)}/>}
  </>;
}

function Diagnostics({chain,symbol,now,clock,status,remote,setupAlerts,intraday,active,close}){
  const connection=useConnectionStatus(readPassive,5000,{visibleOnly:true});
  const bridge=ibkrLiveHealth(connection);
  const {journalStamp,zoneLabel}=useDisplayTime();
  const stamp=t=>t?journalStamp(t):'—';
  const rows=chain.contracts||[],{states,live,volume,interest,models,oldest}=feedHealth(rows,clock,now);
  const {roundTrip,lastReady,received}=chain.health||{};
  const rules=remote.rules||[],watching=rules.filter(a=>a.state==='Watching').length;
  const missing=n=>live?live-n+' of '+live:'—';
  return <Modal wide title="Live data diagnostics" subtitle={(symbol||'Options')+' · '+zoneLabel+' · Updates while visible'} onClose={close} className="feed-health">
    <section>
      <h3>IBKR market feed · {bridge.label}</h3>
      <p>{bridge.message}</p>
      <dl>
        <dt>Last market update</dt><dd>{stamp(connection.state?.lastQuoteAt||connection.state?.lastTradeAt)}</dd>
        <dt>Underlying trade</dt><dd>{stamp(chain.stock?.tradeTime)}</dd>
      </dl>
    </section>
    <section>
      <h3>Options chain · {status}</h3>
      <p>{states.length?states.map(([name,n])=>n+' '+name.toLowerCase()).join(' · '):'No contract quotes available'}</p>
      <dl>
        <dt>Last ready window</dt><dd>{stamp(lastReady)}</dd>
        <dt>Last request completed</dt><dd>{stamp(received)}</dd>
        <dt>Desk request time</dt><dd>{Number.isFinite(roundTrip)?roundTrip+' ms':'—'}</dd>
        <dt>Oldest live bid or ask</dt><dd>{oldest===null?'—':(oldest/1000).toFixed(1)+' s ago'}</dd>
        {active&&<><dt>{contractLabel(active)} · Bid / ask received</dt><dd>{stamp(active.bidAt)} / {stamp(active.askAt)}</dd></>}
      </dl>
      <p>Request time measures the browser round trip to the desk. Quote age starts when the feed receives a price. Exchange latency is unknown.</p>
    </section>
    <section>
      <h3>Missing or stale fields · Live contracts</h3>
      <dl>
        <dt>Model delta · 15s</dt><dd>{missing(models)}</dd>
        <dt>Volume · 5m</dt><dd>{missing(volume)}</dd>
        <dt>Open interest · 5m</dt><dd>{missing(interest)}</dd>
        <dt>Yahoo 5m history · {intraday.status}</dt><dd>{stamp(intraday.fetchedAt)}</dd>
      </dl>
    </section>
    <section>
      <h3>Background alerts</h3>
      <p>{!remote.rules?remote.status==='loading'?'Checking contract alerts…':'Contract alerts unavailable':
        !remote.enabled?'Contract feed disabled':watching+' of '+rules.length+' contract alerts watching'}</p>
      {rules.length>0&&<details><summary>Contract coverage</summary>
        {rules.map(r=><p key={r.id}>{r.label} · {r.state}</p>)}
      </details>}
      <strong>Setup scanner</strong>
      {setupAlerts?.error?<p>Scan status unavailable</p>:setupAlerts?.feed?<MonitorStatus feed={setupAlerts.feed}/>:<p>Checking scanner…</p>}
      {setupAlerts?.feed?.ranges&&<p>Background opening ranges · {setupAlerts.feed.ranges.filter(r=>r.state==='Watching').length} watching · {setupAlerts.feed.ranges.filter(r=>r.state.startsWith('Paused')).length} paused</p>}
      <p>Browser-only contract and opening-range alerts require a visible view.</p>
    </section>
  </Modal>;
}
