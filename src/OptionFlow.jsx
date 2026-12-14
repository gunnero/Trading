import {useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {optionRequest} from './useOptionChain';
import {activeContracts,totals} from './data/option-flow.mjs';
import {chainClock,contractLabel} from './data/option-chain.mjs';

const dollars=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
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
    <div className="oc-line">
      <h2>Unusual options activity</h2>
      <Connection flow={flow} refresh={refresh}/>
    </div>
    <div>
      <h3>IBKR · {chain.symbol||'Selected chain'} {chain.expiry} · Volume above open interest</h3>
      <small>Out-of-the-money contracts in this window. Volume and OI received within five minutes. These totals cannot identify individual trades or their direction.</small>
      {activity.length?<div className="oc-actions">{activity.map(c=><button key={c.key} className="oc-date" onClick={()=>inspect(c)}>
        {contractLabel(c)} · {c.volume.toLocaleString()} vol / {c.oi.toLocaleString()} OI
      </button>)}</div>:<small>No verified matches in the current live window.</small>}
    </div>
    <div>
      <div className="oc-line"><h3>Unusual Whales · Watchlist prints</h3>
        {flow.status==='ready'&&<select value={scope} onChange={e=>setScope(e.target.value)} aria-label="Trade filter">
          <option value="all">Watchlist + SPY / QQQ</option><option value="selected">{chain.symbol||'Selected ticker'}</option>
        </select>}
      </div>
      <small>Single-leg, ask-side, out of the money · $45,000+ premium per trade · volume above OI. Repeats count the same ticker, expiry, strike and side. Prints can be delayed and cannot establish opening intent or direction.</small>
      {flow.status==='ready'?<>
        <small>{flow.day&&flow.day+' NY · '}Latest {flow.limited?'500':'matching'} trades · checked {journalStamp(flow.at)} {zoneLabel}{now-flow.at>120000?' · Cached / old':''}</small>
        {rows.length?<><div className="oc-actions">
          <strong>{rows.length} prints</strong>
          <strong className="green">Calls {dollars(premium.C)}</strong>
          <strong className="red">Puts {dollars(premium.P)}</strong>
        </div>
        <div className="oc-prints">{rows.map((r,i)=><div key={i} className="oc-line">
          <div><strong>{contractLabel(r)} · {r.expiry}</strong> {count(r)>1&&<strong className="amber">×{count(r)} prints</strong>}
            <small>{clockTime(r.at,true)} {zoneLabel} · {r.size} contracts · {r.volume.toLocaleString()} vol / {r.oi.toLocaleString()} OI</small>
          </div>
          <div className="oc-actions"><strong>{dollars(r.premium)}</strong>
            <button className="oc-date" disabled={r.expiry<(['SPY','QQQ'].includes(r.symbol)?fundCutoff:stockCutoff)} onClick={()=>review(r)}>View chain</button>
          </div>
        </div>)}</div></>:<small>No matching prints in this sample.</small>}
      </>:<small>{flow.message||(flow.status==='loading'?'Checking trade feed…':'Trade feed disconnected. Connect to see individual trades and premium totals.')}</small>}
    </div>
  </section>;
}
