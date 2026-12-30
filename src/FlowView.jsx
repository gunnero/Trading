import {useEffect,useLayoutEffect,useMemo,useState} from 'react';
import {readView,writeView} from './useDeskView';
import {useDisplayTime} from './DisplayTime';
import {levelDistances} from './data/setup-checklist.mjs';
import {marketDay} from './data/calendar.mjs';
import {contractLabel,daysToExpiry} from './data/option-chain.mjs';
import {acceleration,addSample,broadTotals,buckets,pairs,compare,describe,lead,liveFrame,printsAt,relative,unusual} from './data/flow-review.mjs';
import {FlowHistory,compact,fmt,Period,signed,Switch,useRecords} from './FlowHistory';
import {flowSummary,sampleNote,scopeNote} from './data/flow-summary.mjs';
import {tapeTotals} from './data/flow-tape.mjs';
import {FlowReading} from './FlowReading';
import {FlowContext} from './FlowContext';
import {FlowAlerts,useFlowRules} from './FlowAlerts';
import {Divergence,FlowTimeline,TradePressure} from './FlowTape';
import './flow-view.css';

function Panel({title,id,initial=false,badge,children}){
  const key='desk.flow.panel.'+id;
  const [open,set]=useState(()=>readView(key)??initial);
  return <details className="oc-box fv-panel" open={open} onToggle={e=>{
    if(e.target!==e.currentTarget)return;
    set(e.target.open);writeView(key,e.target.open);
  }}>
    <summary>{title} <small>{badge}</small></summary>
    <div className="fv-body">{children}</div>
  </details>;
}
function Split({label,data,note}){
  const total=data&&data.calls+data.puts;
  const pct=total?100*data.calls/total:0;
  return <div className="fv-split">
    <div className="oc-line"><h3>{label}</h3><b>P/C {fmt(data?.pc)}</b></div>
    {data?<><div className="oc-line">
      <span>Calls <b>{compact(data.calls)}</b></span><span>Puts <b>{compact(data.puts)}</b></span></div>
      <div className="fv-bar">{!!total&&<i style={{width:pct+'%'}}/>}</div>
      <div className="oc-line"><small>{total?pct.toFixed(1)+'%':'No volume'}</small><small>{data.count?data.count+' pairs':'Ticker total'}</small><small>{total?(100-pct).toFixed(1)+'%':''}</small></div>
      <details><summary>Exact counts</summary>{data.calls.toLocaleString('en-US')} calls · {data.puts.toLocaleString('en-US')} puts</details>
    </>:<small>{note||'No fresh paired readings'}</small>}
  </div>;
}

function Pace({frame,samples,minutes,change,pace,ask,chain,now}){
  const [scope,setScope]=useState('displayed');
  const broad=broadTotals(chain,now);
  const {clockTime,zoneLabel}=useDisplayTime();
  const {delta,speed}=pace;
  const elapsed=Math.floor(((samples.at(-1)?.at||0)-(samples[0]?.at||0))/1000);
  const wait=elapsed<minutes*60?'Observing '+elapsed+' / '+minutes*60+' sec':'Waiting for matching fresh pairs';
  const caption=delta?.move==null?'Price change unavailable':chain.symbol+' '+signed(delta.move)+'%';
  const label=delta?lead(delta):'Collecting';
  const all=frame.volume;
  const stamps=['volume','oi'].map(field=>{
    const legs=pairs(frame.rows,field).flatMap(p=>[p.C,p.P]);
    return legs.length?clockTime(Math.min(...legs.map(c=>c.leg[field+'At'])),true):'—';
  });
  const message='Explain this IBKR window without inferring trade direction. Compare price, added contracts and cumulative volume. '+
    chain.symbol+' '+frame.day+' '+clockTime(frame.at,true)+' '+zoneLabel+' exp '+frame.expiry+' strikes '+chain.window.join(', ')+
    ', session calls/puts '+all?.calls+'/'+all?.puts+', '+all?.count+' paired strikes, OI P/C '+fmt(frame.oi?.pc)+
    (delta?', '+minutes+'m '+caption+', added calls/puts '+delta.calls+'/'+delta.puts+' on '+delta.count+' matched pairs.':' Recent changes unavailable.');
  return <>
    <div className="fv-strip">
      <small>{chain.symbol} · {frame.expiry} · {daysToExpiry(frame.day,frame.expiry)} DTE · IBKR</small>
      <div className="oc-line"><strong>{label==='Collecting'?wait:label==='Even'?'Equal added volume':label+' led added volume'}</strong>
        <b>{delta?caption:''}</b></div>
      <small>{delta?clockTime(delta.start,true)+' – '+clockTime(delta.at,true)+' '+zoneLabel+' · '+delta.count+' matched pairs':'Keep this window visible for live changes. See Session review for earlier readings.'}</small>
      <Divergence delta={delta}/>
      <Period value={minutes} change={change}/>
    </div>
    <Switch label="Volume coverage" value={scope} change={setScope} options={[[ 'displayed','Displayed strikes'],['ticker','Ticker totals']]}/>
    {scope==='ticker'?<>
      <p>IBKR · {chain.symbol} underlying statistics across expirations. These totals have a different scope from the selected expiry. The interval, heatmap and alerts still track displayed strikes.</p>
      <div className="fv-cards">{[['volume','Session volume'],['oi','Open interest']].map(([field,name])=>
        <div key={field}><Split label={name} data={broad[field]} note="Both IBKR sides required · unavailable"/>
        {broad[field]&&<small>Oldest receipt {clockTime(broad[field].oldest,true)} {zoneLabel}</small>}</div>)}</div>
      {broad.volume&&all&&<p>Volume leader · Ticker {lead(broad.volume)} · Displayed {lead(all)}</p>}
    </>:<>
    <div className="fv-cards">
      {delta&&<Split label={minutes+'m added'} data={delta}/>}
      <Split label="Session volume" data={all}/>
      <Split label="Open interest" data={frame.oi}/>
    </div>
    <div className="fv-notes">
      <p><b>Window</b> · {Math.min(...chain.window)}–{Math.max(...chain.window)} · {chain.window.length} displayed strikes. Filters on the quote table do not change this sample.</p>
      <p>Oldest receipt · Volume {stamps[0]} · OI {stamps[1]} {zoneLabel}. OI can reflect a prior session.</p>
      {delta&&<p>Session P/C change {signed(delta.shift)} · pace vs previous {minutes}m {speed?'· calls '+signed(speed.calls)+' · puts '+signed(speed.puts):'needs two matched intervals'}</p>}
    </div>
    </>}
    <FlowTimeline frames={samples} live/>
    <p>Every contract has a buyer and a seller. Calls can lead while price falls. P/C divides puts by calls. A dash means missing data or zero calls.</p>
    {all&&scope==='displayed'&&<button className="text-button" onClick={()=>ask(message)}>Ask DESK about this reading</button>}
  </>;
}
function Heatmap({frame,chain,delta,minutes,inspect,premiums,zones,reason}){
  const [metric,set]=useState('volume');
  const rows=frame.rows.map(c=>({...c,value:metric==='added'?delta?.changes.get(c.key)?.volume:
    metric==='premium'?premiums.get(c.strike+c.right):c[metric]}));
  const peak=Math.max(1,...rows.map(c=>c.value||0));
  function cell(strike,right){
    const matches=rows.filter(c=>c.strike===strike&&c.right===right);
    if(matches.length!==1)return <span>—</span>;
    const c=matches[0],v=c.value;
    return <button type="button" className={'fv-leg fv-'+right} aria-label={'Inspect '+contractLabel(c)+' · '+(v??'unavailable')} onClick={()=>inspect(c.leg)}>
      <i style={{width:100*(v||0)/peak+'%'}}/>{v!=null?(metric==='premium'?'$':'')+compact(v):'—'}
    </button>;
  }
  const groups=buckets(frame,metric==='oi'?'oi':'volume');
  return <div className="fv-stack">
    <Switch value={metric} change={set} label="Heatmap measure" options={[['volume','Volume'],['oi','OI'],['added','+'+minutes+'m'],['premium','Premium']]}/>
    <small>Tap either side for details. Bars use one scale across all strikes. ATM is the nearest listed strike.</small>
    {metric==='premium'&&<small>Unusual Whales · matching filtered prints only, excluding unmatched trades. A dash means no available match.</small>}
    {metric==='added'&&!delta&&<small>Waiting for a complete interval.</small>}
    <div className="fv-map">
      <div><b>Calls</b><b>Strike</b><b>Puts</b></div>
      {chain.window.map(s=>{
        const zone=zones.find(z=>s>=z.low&&s<=z.high);
        return <div key={s} className={frame.atm===s?'fv-atm':''}>
          {cell(s,'C')}<strong>{s}{s===frame.atm&&<small>ATM</small>}{zone&&<small>{zone.type==='S'?'Supply':'Demand'}</small>}</strong>{cell(s,'P')}
        </div>;
      })}
    </div>
    <small>{reason||'Zone labels mark strikes inside today’s confirmed supply or demand levels.'}</small>
    {['volume','oi'].includes(metric)&&!!groups.length&&<>
      <h3>{metric==='volume'?'Volume':'Open interest'} by moneyness</h3>
      <div className="fv-map">{groups.map(([key,g])=><div key={key}><span>{compact(g.C)}</span><b>{key}</b><span>{compact(g.P)}</span></div>)}</div>
    </>}
  </div>;
}

function Ranking({rows,minutes,inspect,prior}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const [order,sort]=useState('volume');
  const list=[...rows].sort((a,b)=>(b[order]??-1)-(a[order]??-1)||a.strike-b.strike);
  return <div className="fv-stack">
    <div className="oc-line"><small>OTM · volume above OI</small>
      <select aria-label="Rank activity by" value={order} onChange={e=>sort(e.target.value)}>
        {Object.entries({volume:'Volume',multiple:'Volume / OI',added:'Added volume',premium:'Print premium'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
    </div>
    {list.map(c=>{
      const rvol=relative(c,c.leg.volumeAt,prior);
      return <button type="button" key={c.key} className="fv-row" onClick={()=>inspect(c.leg)}>
        <span className="oc-line"><b>{contractLabel(c)} {c.zone==='S'?'· Supply':c.zone==='D'?'· Demand':''}</b>
          <strong>{c.multiple!=null?fmt(c.multiple)+'× OI':'OI zero'}</strong></span>
        <span className="oc-line"><span>Vol {compact(c.volume)} · OI {compact(c.oi)}</span><span>{minutes}m {c.added==null?'—':'+'+compact(c.added)}</span></span>
        <small>Distance {signed(c.diff)} USD ({signed(c.distance)}%) · IV Δ {Number.isFinite(c.ivMove)?signed(c.ivMove)+' pp':'—'}</small>
        <small>Spread {c.width==null?'—':fmt(c.width)+'%'} {c.width>5?'· Wide':''} · RVOL {rvol==null?'—':fmt(rvol)+'×'} · Prints {c.premium?'$'+compact(c.premium):'—'}</small>
        <small>First observed {c.first?clockTime(c.first):'—'} · Volume {clockTime(c.leg.volumeAt,true)} {zoneLabel}</small>
      </button>;
    })}
    {!list.length&&<p>No qualifying contracts with fresh spot, volume and open interest.</p>}
    <small>RVOL needs this contract in three prior saved sessions at the same New York minute. Print premium sums only today's matching Unusual Whales sample. Wide means over 5% of midpoint. IV change is in percentage points.</small>
  </div>;
}

function paceAt(samples,minutes){
  const index=samples.length-1;
  const delta=compare(samples,index,minutes);
  const prior=delta&&compare(samples,samples.findIndex(r=>r.at===delta.start),minutes);
  return {delta,speed:acceleration(delta,prior)};
}

function useFlowWindow(chain,now,minutes){
  const [history,save]=useState([]);
  const live=liveFrame(chain,now);
  useEffect(()=>{
    const clear=()=>save([]);
    document.addEventListener('visibilitychange',clear);
    return ()=>document.removeEventListener('visibilitychange',clear);
  },[]);
  // Commit the new sample before painting so the summary does not flash back
  // to the collecting state on every quote update.
  useLayoutEffect(()=>{
    if(!document.hidden)save(prev=>!live&&!prev.length?prev:addSample(prev,live));
  },[chain,live?.scope]);
  const valid=!!live&&history.at(-1)?.scope===live.scope&&history.at(-1).at===live.at;
  const pace=useMemo(()=>paceAt(valid?history:[],minutes),[history,minutes,valid]);
  return {history,valid,pace,frame:live&&describe(live)};
}

function Summary({chain,now,frame,pace,minutes,preference,mini=false}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const {headline,interval,session}=flowSummary(frame,pace,minutes,chain.symbol);
  const ticker=!mini&&scopeNote(frame,broadTotals(chain,now).volume,chain.stock);
  const sample=!mini&&frame&&sampleNote(tapeTotals(frame));
  const oldest=frame?.volume&&Math.min(...frame.volumePairs.flatMap(p=>[p.C.leg.volumeAt,p.P.leg.volumeAt]));
  return <section tabIndex={-1} aria-label="Flow summary" className={'oc-box fv-summary'+(mini?' fv-mini':'')}>
    <div className="oc-line">
      <h2>Flow summary</h2>
      {mini?<button type="button" className="text-button" onClick={()=>preference.change(false)}>Hide summary</button>:
        <label><input type="checkbox" checked={preference.enabled} onChange={e=>preference.change(e.target.checked)}/>Show compact summary in Classic</label>}
    </div>
    {frame&&<small>IBKR · {chain.symbol} · {chain.expiry} · {frame.volume?.count||0}/{chain.window.length} displayed strikes paired
      {oldest!=null&&<> · Oldest volume {clockTime(oldest,true)} {zoneLabel}</>}</small>}
    <strong>{headline}</strong>
    {session&&<p>{session}{mini&&<> · {pace.delta.count} matched {pace.delta.count===1?'strike':'strikes'} in 5m</>}</p>}
    {!mini&&interval&&<p>{interval}</p>}
    {!mini&&frame&&<>
      <p className="fv-ticker">{ticker||'Ticker comparison waiting for synchronized volume across expirations.'}</p>
      <small className="fv-sampling">{sample||'Waiting for recent IBKR trades on both sides of a strike.'}</small>
    </>}
    {frame?.volume&&<small>{mini?'Volume does not establish trade direction.':'Each trade has two sides. These readings cannot tell who opened, closed or hedged a position.'}</small>}
  </section>;
}

// Classic uses only the chain it already receives. No history, aggregate
// subscription, alert rules or comparison legs are requested by this card.
export function CompactFlow({chain,now,preference}){
  const minutes=5;
  const {frame,pace}=useFlowWindow(chain,now,minutes);
  return <Summary mini {...{chain,now,frame,pace,minutes,preference}}/>;
}

export function FlowView({chain,flow,now,roles,listing,inspect,ask,notify,preference}){
  const [minutes,select]=useState(5);
  const [config,update]=useFlowRules();
  const {history,valid,pace,frame}=useFlowWindow(chain,now,minutes);
  const day=marketDay(now),archive=useRecords(listing,day);
  const earlier=archive.dates.filter(d=>d<day);
  const d1=useRecords(earlier[0]?listing:null,earlier[0]),d2=useRecords(earlier[1]?listing:null,earlier[1]),d3=useRecords(earlier[2]?listing:null,earlier[2]);
  const prior=useMemo(()=>[d1.rows,d2.rows,d3.rows],[d1.rows,d2.rows,d3.rows]);
  const rulePace=useMemo(()=>paceAt(config.enabled&&valid?history:[],config.minutes),[history,config.minutes,config.enabled,valid]);
  const {reason}=levelDistances(roles,frame&&chain.stock,now);
  const zones=reason?[]:roles.instrument.zones.filter(z=>['S','D'].includes(z.type));
  const premiums=printsAt(flow,chain,now);
  const readings=archive.rows.filter(f=>f.expiry===chain.expiry);
  const matches=delta=>unusual(frame,delta,premiums,readings,zones);
  const list=matches(pace.delta);
  return <FlowReading chain={chain} records={archive.rows} samples={history} minutes={minutes} second={Math.floor(now/1000)}>
    <Summary {...{chain,now,frame,pace,minutes,preference}}/>
    <Panel title="Calls vs puts" id="pace" initial badge={frame?listing:'Waiting for live readings'}>
      {frame?<Pace now={now} frame={frame} samples={valid?history:[]} minutes={minutes} change={select} pace={pace} ask={ask} chain={chain}/>
        :<p>Live comparison paused. Check Session review for recorded windows.</p>}
    </Panel>
    <Panel title="Flow comparisons" id="comparisons" initial badge={'IBKR · '+listing}>
      <FlowContext key={listing} {...{frame,chain,now,minutes,delta:pace.delta,inspect,archive,prior,day}}/>
    </Panel>
    <Panel title="Trade pressure & premium" id="tape" initial badge="IBKR · Sample">
      {frame?<TradePressure frame={frame} displayed={chain.window.length}/>:<p>Trade sampling paused. A live chain is required.</p>}
    </Panel>
    <Panel title="Session review" id="review" initial badge={day}>
      <FlowHistory key={listing} listing={listing} now={now} change={select} todayRecords={archive} expiry={chain.expiry} minutes={minutes} ask={ask}/>
    </Panel>
    <Panel title="Strike heatmap" id="heatmap" initial badge={chain.expiry}>
      {frame?<Heatmap {...{frame,chain,delta:pace.delta,minutes,inspect,premiums,zones,reason}}/>:<p>Waiting for a live chain.</p>}
    </Panel>
    <Panel title="Unusual options activity" id="activity" initial badge={frame?list.length+' matches':''}>
      <Ranking rows={list} minutes={minutes} inspect={inspect} prior={prior}/>
    </Panel>
    <Panel title="Flow alerts" id="alerts" badge={config.enabled?'On':'Off'}>
      <FlowAlerts {...{config,update,frame,listing,notify,...rulePace}} activity={matches(rulePace.delta)}/>
    </Panel>
  </FlowReading>;
}
