import {useState} from 'react';
import {CaretRight} from '@phosphor-icons/react';
import {useDisplayTime} from './DisplayTime';
import {optionRequest} from './useOptionChain';
import {activeContracts,totals} from './data/option-flow.mjs';
import {chainClock,contractLabel} from './data/option-chain.mjs';

const dollars=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
const number=n=>n.toLocaleString('en-US');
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

export function OptionFlow({flow,refresh,chain,now,inspect,review}){
  const {clockTime,journalStamp,zoneLabel}=useDisplayTime();
  const activity=activeContracts(chain,now);
  const [scope,setScope]=useState('all');
  const current=chain.listing||chain.symbol;
  const rows=(flow.rows||[]).filter(r=>scope==='all'||r.key===current);
  const {premium,count}=totals(rows);
  const stockCutoff=chainClock(now,'stock').first,fundCutoff=chainClock(now).first;
  return <section className="oc-box oc-flow" aria-label="Unusual options activity">
    <div>
      <div className="oc-line">
        <h2>Unusual options activity</h2>
        <span className="muted">IBKR{chain.symbol&&<> · <strong>{chain.symbol}</strong></>}{chain.expiry&&' · Expires '+chain.expiry}</span>
      </div>
      <p className="oc-activity-description">Out-of-the-money contracts with volume above open interest.</p>
      {activity.length?<div className="oc-activity">
        {['C','P'].map(right=><ActivitySide key={right} right={right} activity={activity} inspect={inspect}/>)}
      </div>:<p>No verified matches in the current live window.</p>}
      <small>Only readings received in the last 5 minutes qualify. Totals don’t show individual trades or direction.</small>
    </div>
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
        <small>Prints can be delayed and don’t establish opening intent or direction. Repeats share the same ticker, expiry, strike and side.</small>
        {rows.length?<><div className="oc-actions">
          <strong>{rows.length} prints</strong>
          <strong className="green">Calls {dollars(premium.C)}</strong>
          <strong className="red">Puts {dollars(premium.P)}</strong>
        </div>
        <div className="oc-prints">{rows.map((r,i)=><div key={i} className="oc-line">
          <div><strong>{contractLabel(r)} · {r.expiry}</strong> {count(r)>1&&<strong className="amber">×{count(r)} prints</strong>}
            <small>{clockTime(r.at,true)} {zoneLabel} · {number(r.size)} contracts · Volume {number(r.volume)} · Open interest {number(r.oi)}</small>
          </div>
          <div className="oc-actions"><strong>{dollars(r.premium)}</strong>
            <button className="oc-date" disabled={r.expiry<(['SPY','QQQ'].includes(r.symbol)?fundCutoff:stockCutoff)} onClick={()=>review(r)}>View chain</button>
          </div>
        </div>)}</div></>:<small>No matching prints in this sample.</small>}
      </>:<small>{flow.message||(flow.status==='loading'?'Checking trade feed…':'Trade feed disconnected. Connect to see individual trades and premium totals.')}</small>}
    </div>
  </section>;
}
