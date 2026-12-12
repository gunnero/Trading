import {useEffect,useRef,useState} from 'react';
import {ArrowClockwise,DownloadSimple} from '@phosphor-icons/react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {PageHeader} from './PageHeader';
import {MonitorStatus} from './DeskSetupAlerts';
import {compareStrategies,executionStats,strategyStats} from './data/strategy-stats.mjs';
import {zoneText,zoneName} from './data/market';
import {marketDay} from './data/calendar.mjs';
import {tradeDirection} from './data/journal-review.mjs';
import './strategy-journal.css';

const number=(n,digits=2)=>Number.isFinite(n)?n.toFixed(digits):'—';
const usd=n=>Number.isFinite(n)?n.toLocaleString('en-US',{style:'currency',currency:'USD'}):'—';
const move=n=>Number.isFinite(n)?(n>0?'+':'')+number(n,3)+'%':'—';
const tone=n=>n>0?'green':n<0?'red':'';
const fields=[
  ['capital','Position budget ($)',1,1000000],['risk','Risk per position ($)',0.01,1000000],
  ['daily','Daily setup cap',1,100],['slippage','Slippage per side (bp)',0,500],['fee','Fee per side ($)',0,100],
];
const decisions={take:'Take',wait:'Wait',skip:'Skip'};
function Simulator({settings,monitor,busy,save}){
  const [enabled,setEnabled]=useState(settings.enabled);
  function submit(event){
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const values=Object.fromEntries(fields.map(([name])=>[name,Number(data.get(name))]));
    save({action:'settings',settings:{...values,enabled},confirmed:data.has('confirmed')});
  }
  return <details className="strategy-box">
    <summary>Paper trading <span>{settings.enabled?(monitor?'Enabled':'Waiting for monitoring'):'Off'}</span></summary>
    <p>Simulate new confirmed setups in whole underlying shares. No broker connection or option fills. A confirmation reserves one daily slot. Enter at the next full candle’s open after detection and exit at the far zone edge or the third close. A gap can exceed the risk limit.</p>
    <p>Costs apply to entry and exit. A basis point is 0.01%. Complete candles from the original feed are required. Changing settings affects future setups only. Pausing monitoring also pauses outcome tracking.</p>
    <form onSubmit={submit}>
      <div className="strategy-fields">{fields.map(([name,label,min,max])=><label key={name}>{label}
        <input type="number" name={name} min={min} max={max} required step={name==='daily'?1:.01} defaultValue={settings[name]}/>
      </label>)}</div>
      <label className="strategy-check"><input type="checkbox" checked={enabled} onChange={event=>setEnabled(event.target.checked)}/> Automatically simulate new confirmed setups</label>
      {enabled&&<label className="strategy-check"><input type="checkbox" required name="confirmed"/> I reviewed the limits for paper trading only.</label>}
      <button className="button primary" disabled={busy}>Save paper settings</button>
    </form>
  </details>;
}

function Observation({row,busy,save,trades}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const stamp=t=>journalStamp(t*1000);
  const sim=row.outcome.simulation;
  const matches=trades.filter(t=>t.symbol===row.symbol&&marketDay(t.entryAt)===row.day&&tradeDirection(t)===row.direction&&/^vanquish/i.test(t.firm));
  function submit(event){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    save({action:'decision',id:row.id,decision:form.get('decision')||null,comment:form.get('comment'),previous:row.decided});
  }
  return <details className="strategy-row">
    <summary><strong>{row.symbol} · {row.frame}</strong>
      <span>{stamp(row.confirmedAt)}</span><span>{row.direction} · {row.qualified?'Confirmed':'Indicator conflict'}</span>
      <span>{decisions[row.decision]||'Unrecorded'}</span><b className={tone(row.outcome.move)}>{move(row.outcome.move)}</b>
    </summary>
    <div className="strategy-detail">
      <div>
        <h3>{zoneName(row.zone.type)} {zoneText(row.zone)}</h3>
        <p>{row.listing} · {row.source} · {row.rule}</p>
        <p>{row.sourceFrame} levels · {row.sheet?.id?'Version '+row.sheet.id:'Version unavailable'} · {row.sheet?.saved?'Saved '+journalStamp(row.sheet.saved):'Import time unknown'}</p>
        <p>{row.event} · Captured {journalStamp(row.captured)} {zoneLabel} · Quote {number(row.quote)} {row.observed&&'at '+journalStamp(row.observed)}</p>
        {row.initialConflict&&<p>Initially conflicted at {journalStamp(row.initialConflict.captured)}. Measurement starts from the first aligned observation.</p>}
        <p>{row.checks.map(check=>check.name+' '+(check.passed?'aligned':'conflict')).join(' · ')}</p>
        {['breakout','confirmation','latest'].map(key=>{
          const bar=row[key],v=bar.indicators||{};
          return <p key={key}><b>{{breakout:'Break',confirmation:'Retest',latest:'Last close'}[key]}</b> · {stamp(bar.end)} · {number(bar.close)}<br/>
            EMA 9 / 21 · {number(v.ema9)} / {number(v.ema21)} · VWAP {number(v.vwap)}</p>;
        })}
        <p>{row.outcome.status==='measured'?`Three bars · ${number(row.outcome.open)} to ${number(row.outcome.close)} · ${move(row.outcome.move)} directional`:row.outcome.status}</p>
        {row.limited&&<p>Paper simulation skipped · Daily cap reached</p>}
        {row.paper&&<p>Paper only · {usd(row.paper.capital)} budget · {usd(row.paper.risk)} risk · {row.paper.slippage} bp and {usd(row.paper.fee)} per side</p>}
        {sim&&<p>{sim.status==='closed'?<><b>{usd(sim.net)} simulated net</b> · {sim.shares} shares · {sim.reason}<br/>
          Entry {number(sim.entry,4)} at {stamp(row.start)} · Exit {number(sim.exit,4)} in bar ending {stamp(sim.exitBarEnd)} · Stop {number(sim.stop)}<br/>
          Gross {usd(sim.gross)} · Slippage {usd(sim.slippage)} · Fees {usd(sim.fees)}</>:sim.reason}</p>}
      </div>
      <div>
        <form onSubmit={submit} key={row.decided||'new'}>
          <label>Decision<select defaultValue={row.decision||''} name="decision"><option value="">Unrecorded</option>
            {Object.entries(decisions).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
          <label>Why did you make this decision?<textarea name="comment" maxLength={500} rows={3} defaultValue={row.comment||''}/></label>
          <button className="button secondary" disabled={busy}>Save decision</button>
          <p>{row.decided?'Recorded '+journalStamp(row.decided)+' · ':''}For review only. No orders or executions are created.</p>
        </form>
        {matches.length>0&&<><h3>Same day and direction</h3><p>Possible Vanquish entries. Verify the timing and setup.</p>
          {matches.map(t=><a key={t.id} href={'#journal/trades/'+encodeURIComponent(t.id)}>{t.symbol} {t.optionType} · {journalStamp(t.entryAt)}</a>)}</>}
      </div>
    </div>
  </details>;
}

function Comparisons({rows}){
  const [dimension,setDimension]=useState('listing');
  const groups=compareStrategies(rows,dimension);
  const scale=Math.max(.001,...groups.map(item=>Math.abs(item.mean||0)));
  return <section className="strategy-box">
    <div className="strategy-line"><h2>Compare outcomes</h2>
      <label>Group by<select value={dimension} onChange={event=>setDimension(event.target.value)}>
        {Object.entries({listing:'Listing',checks:'EMA and VWAP',event:'CPI and FOMC',decision:'Decision',direction:'Direction',timeframe:'Interval',source:'Feed',session:'Session'}).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select></label>
    </div>
    <p>The comparison includes confirmed setups and conflicts unless filtered. Mean directional change runs from the first full open after detection to the third close. Falling prices count positively for bearish setups. Missing windows stay unmeasured. Event groups use the nearest listed release on the U.S. session date.</p>
    {groups.map(group=><div className="strategy-group" key={group.name}>
      <strong>{group.name}</strong><span>{group.measured} of {group.count} measured</span>
      <div className="strategy-bar" aria-hidden="true"><i style={{width:Math.abs(group.mean||0)/scale*50+'%',background:group.mean<0?'var(--red)':'var(--green)',[group.mean<0?'right':'left']:'50%'}}/></div>
      <b className={tone(group.mean)}>{move(group.mean)}</b>
      <span>{group.simulated} paper · {usd(group.net)}</span>
    </div>)}
  </section>;
}

function JournalEvidence({trades}){
  const rows=executionStats(trades);
  return <details className="strategy-box">
    <summary>Execution review <span>Saved options</span></summary>
    <p>All closed workspace option records, independent of the setup filters. Gross USD before fees. Classifications use your tags and entry checks. An unclassified trade has no assumed intent. Mistake tags can overlap.</p>
    {rows.map(row=><div className="strategy-line strategy-execution" key={row.broker+row.label}>
      <strong>{{trades:'Vanquish',broker:'Trading 212',ibkr:'IBKR',other:'Other'}[row.broker]} · {row.label}</strong>
      <span>{row.count} entries · {row.early} early or missed retest</span><b className={tone(row.gross)}>{usd(row.gross)}</b>
    </div>)}
    {!rows.length&&<p>No closed option entries in this workspace.</p>}
    <a href="#journal/coach">Open Journal Coach for broker filters and synced IBKR trades</a>
  </details>;
}

function download(data){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='strategy-history.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function StrategyJournal({workspace,nav}){
  const [data,setData]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false),[symbol,setSymbol]=useState(''),[kind,setKind]=useState(''),[limit,setLimit]=useState(25);
  const active=useRef(null);
  const journal=useRef(null);
  const trades=workspace.data.journal?.trades||[];
  async function request(input){
    if(active.current&&!input)return;
    active.current?.abort();
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);
    try{
      const monitor=input?.action==='enable'||input?.action==='disable';
      const options={signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])};
      const response=await apiFetch('/api/desk/'+(monitor?'setup-alerts':'strategy'),{...options,
        ...(input&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)})});
      const result=await response.json();
      if(!response.ok)throw Error(result.message||'Could not load strategy history.');
      if(active.current!==controller)return;
      setData(current=>monitor?{...current,monitor:result}:result);
      setError('');
      if(input)setNotice(monitor?'Monitoring updated.':input.action==='settings'?'Paper settings saved.':'Decision saved.');
    }catch(err){
      if(!controller.signal.aborted)setError(err.message);
    }finally{
      if(active.current===controller){active.current=null;setBusy(false);}
    }
  }
  useEffect(()=>{
    const refresh=()=>{
      if(!document.hidden&&!journal.current?.querySelector('form:focus-within'))void request();
    };
    refresh();
    const timer=setInterval(refresh,60000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh);active.current?.abort();active.current=null;};
  },[]);
  const rows=(data?.rows||[]).filter(row=>(!symbol||row.listing===symbol)&&(!kind||
    (kind==='qualified'?row.qualified:kind==='conflict'?!row.qualified:kind==='paper'?!!row.paper:kind===row.decision)));
  const stats=strategyStats(rows);
  const {zoneLabel}=useDisplayTime();
  return <div className="journal-page jt-page">
    <PageHeader title="Strategy" description="Track breakouts, review your decisions and compare the next three candles." actions={<>
      <button className="button secondary" disabled={busy} onClick={()=>request()}><ArrowClockwise size={16}/>Refresh</button>
      <button className="button secondary" disabled={!data} onClick={()=>download(data)}><DownloadSimple size={16}/>Export history</button></>}/>
    {nav}
    <div className="strategy-journal" ref={journal}>
      {error?<p role="alert">{error} {data&&'Showing the previous snapshot.'}</p>:notice?<span role="status">{notice}</span>:null}
      {!data&&!error&&<p>Loading strategy history…</p>}
      {data&&<>
        <section className="strategy-box strategy-line">
          <MonitorStatus feed={data.monitor}/>
          <button className="button primary" disabled={busy} onClick={()=>request({action:data.monitor.enabled?'disable':'enable'})}>
            {data.monitor.enabled?'Pause monitoring':'Enable monitoring'}</button>
        </section>
        <Simulator key={JSON.stringify(data.settings)} settings={data.settings} monitor={data.monitor.enabled} save={request} busy={busy}/>
        <div className="strategy-line">
          <h2>Observed setups</h2>
          <div className="strategy-filters">
            <select aria-label="Filter by listing" value={symbol} onChange={event=>setSymbol(event.target.value)}><option value="">All listings</option>
              {[...new Set(data.rows.map(row=>row.listing))].sort().map(name=><option key={name}>{name}</option>)}</select>
            <select aria-label="Filter by setup" value={kind} onChange={event=>setKind(event.target.value)}><option value="">All observations</option>
              {Object.entries({qualified:'Confirmed',conflict:'Indicator conflicts',paper:'Paper setups',...decisions}).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
          </div>
        </div>
        <div className="strategy-metrics">{[['Confirmed',stats.confirmed],['Measured',stats.measured],['Favorable',stats.measured?stats.favorable+' / '+stats.measured:'—'],['Mean move',move(stats.mean)],['Paper net',usd(stats.net)]].map(([label,value])=>
          <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
        {data.truncated&&<p>Showing the latest 1,000 observations. Filters and export apply to that window.</p>}
        {rows.length?<><Comparisons rows={rows}/>
          <section className="strategy-box"><h2>Decision log</h2><p>{zoneLabel} · Underlying moves and simulated fills are separate from broker results. Decisions can be recorded after the outcome.</p>
          {rows.slice(0,limit).map(row=><Observation key={row.id} row={row} busy={busy} save={request} trades={trades}/>)}
          {rows.length>limit&&<button className="text-button" onClick={()=>setLimit(limit+25)}>Show more</button>}</section>
        </>:<section className="strategy-box"><h2>{data.rows.length?'No matching observations':'No setups recorded yet'}</h2>
          <p>{data.rows.length?'Change the filters to see other observations.':'Enable monitoring and supply current session levels. During regular hours DESK checks once a minute, including when the page is closed. Only new observed retests and indicator conflicts are recorded. Outages or missed scans can leave gaps.'}</p>
          <a href="#levels">Review key levels</a></section>}
        <JournalEvidence trades={trades}/>
        <details className="strategy-box"><summary>Scan coverage <span>Last 30 monitored sessions</span></summary>
          {data.coverage.map(c=><p key={c.day}>{c.day} · {c.scans} scans · {c.gaps} with gaps · Last scan {c.usable}/{c.eligible} usable</p>)}
          {!data.coverage.length&&<p>No session scans recorded yet.</p>}
        </details>
      </>}
    </div>
  </div>;
}
