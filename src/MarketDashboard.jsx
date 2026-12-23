import {RecordTable} from './RecordTable';
import {useEffect,useState} from 'react';
import {marketDay,addDays} from './data/calendar.mjs';
import {chartSnapshot} from './data/market-integrity.mjs';
import {apiFetch} from './auth-client';
import {visiblePoll} from './visiblePoll';
import {useMarketQuotes} from './useMarketData';
import {useDisplayTime} from './DisplayTime';
import {quotePrice} from './data/quotes.mjs';
import {boardProfile,eventWindow,worldMarkets} from './data/market-dashboard.mjs';
import {readView,writeView} from './useDeskView';
import {useEarningsRevenue,revenueDetail} from './EarningsRevenue';
import {formatEarningsRevenue,revenueSurprise} from './data/earnings-revenue.mjs';

const storage='trading-desk.market-dashboards.v1';
const pct=n=>Number.isFinite(n)?n.toFixed(2)+'%':'—';
export function Boards({profile,apply,symbols,pins,panels}){
  const [name,edit]=useState(''),[status,tell]=useState('');
  const [saved,store]=useState(()=>{
    const values=readView(storage);
    return Array.isArray(values)?values.map(v=>boardProfile(v,pins,symbols,panels)).filter(Boolean).slice(0,12):[];
  });
  function update(rows){
    if(rows.length>12)return tell('Remove a board before saving another.');
    writeView(storage,rows);
    if(JSON.stringify(readView(storage))!==JSON.stringify(rows))return tell('Browser storage unavailable.');
    store(rows);tell('Saved in this browser.');
  }
  function move(index,step){
    const next=profile.panels.slice();
    next.splice(index+step,0,next.splice(index,1)[0]);
    apply({...profile,panels:next});
  }
  return <details><summary>Dashboard layouts &amp; comparisons</summary>
    <h3>Correlation series</h3>
    <div className="record-line">{symbols.map(k=><label key={k}><span>
      <input type="checkbox" checked={profile.compare.includes(k)} disabled={profile.compare.length===2&&profile.compare.includes(k)}
        onChange={e=>apply({...profile,compare:e.target.checked?[...profile.compare,k]:profile.compare.filter(s=>s!==k)})}/> {k}</span></label>)}</div>
    {profile.panels.map((label,i)=><div key={label} className="record-line">{label}
      <button className="text-button" disabled={!i} aria-label={'Move '+label+' up'} onClick={()=>move(i,-1)}>↑</button>
      <button className="text-button" disabled={i===profile.panels.length-1} aria-label={'Move '+label+' down'} onClick={()=>move(i,1)}>↓</button>
    </div>)}
    <div className="record-line">
      <input aria-label="Dashboard name" placeholder="Layout name" value={name} maxLength={48} onChange={e=>edit(e.target.value)}/>
      <button className="button secondary" disabled={!name.trim()} onClick={()=>update([...saved.filter(v=>v.name!==name.trim()),{...profile,name:name.trim()}])}>
        {saved.some(v=>v.name===name.trim())?'Replace dashboard':'Save dashboard'}
      </button>
    </div>
    <small>Pins, panel order, comparison series and return window · {status}</small>
    {saved.map(board=><div className="record-line" key={board.name}>
      <button className="text-button" onClick={()=>{apply(board);edit(board.name);tell('Loaded '+board.name);}}>Load {board.name}</button>
      <button className="text-button" onClick={()=>update(saved.filter(v=>v!==board))}>Remove {board.name}</button>
    </div>)}
  </details>;
}

export function GlobalQuotes(){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const quotes=useMarketQuotes([],false,Object.keys(worldMarkets),true,false);
  return <section className="panel market-panel record-panel">
    <h2>International indices &amp; currencies</h2>
    <div className="market-tiles">{Object.entries(worldMarkets).map(([id,m])=>{
      const r=quotes[id],q=r?.quote;
      return <div key={id}>
        <strong>{m.name} · {m.fx&&Number.isFinite(q?.price)?q.price.toFixed(5):quotePrice(q)}</strong>
        <span>{pct(q?.changePercent)} · {q?.sessionDate||'—'} · {m.zone}</span>
        <small>{q?(r.status==='ok'?'May be delayed':'Cached')+' · '+clockStamp(q.observedAt)+' '+zoneLabel:r?.status}</small>
      </div>;
    })}</div>
    <small>Yahoo Finance · Latest observations in each market. Local holidays and trading hours differ. Currency rates show USD per unit.</small>
  </section>;
}

const colors=['var(--primary)','var(--green)','var(--red)','var(--amber,#edab39)'];
export function ComparisonLines({rows,keys,title,normalize=false}){
  if(rows.length<2)return <p>At least two common dates are required.</p>;
  const path=keys.map(k=>rows.map(r=>normalize?(k==='Score'?r[k]-rows[0][k]:100*(r[k]/rows[0][k]-1)):r[k]));
  const low=Math.min(...path.flat()),high=Math.max(...path.flat());
  const coord=(value,i)=>[12+i*736/(rows.length-1),168-(value-low)*144/(high-low||1)].join(',');
  return <figure className="market-lines"><figcaption>{title}</figcaption>
    <div className="record-line">{keys.map((key,i)=><strong style={{color:colors[i]}} key={key}>{key} · {rows.at(-1)[key].toFixed(2)}</strong>)}</div>
    <svg role="img" aria-label={title} viewBox="0 0 760 200">
      {[24,96,168].map(y=><line key={y} x1="12" x2="748" y1={y} y2={y} stroke="var(--border)"/>)}
      {path.map((values,i)=><polyline key={keys[i]} points={values.map(coord).join(' ')} fill="none" stroke={colors[i]} strokeWidth="2.5" strokeDasharray={i===2?'7 3':i===3?'3 3':undefined}/>)}
      <text x="12" y="17">{high.toFixed(2)}</text><text x="12" y="190">{low.toFixed(2)}</text>
    </svg>
    <small>{rows[0].date} – {rows.at(-1).date} · {rows.length} common sessions · Missing dates omitted</small>
  </figure>;
}
export function VolatilityHistory({daily}){
  const keys=['VIX','VIX1D','VXN'];
  const series=keys.filter(k=>daily[k]?.values?.size);
  const dates=[...daily[series[0]]?.values.keys()||[]].filter(d=>series.every(k=>Number.isFinite(daily[k].values.get(d)?.close))).slice(-60);
  const rows=dates.map(date=>({date,...Object.fromEntries(series.map(k=>[k,daily[k].values.get(date).close]))}));
  return <section className="panel market-panel record-panel">
    <h2>Implied volatility history</h2>
    <small>Yahoo Finance · {keys.map(k=>k+' '+(daily[k]?.status||'loading')).join(' · ')} · Index levels represent different markets or horizons.</small>
    {series.length>=2?<ComparisonLines rows={rows} keys={series} title="Completed daily closes · index points"/>:<p>Awaiting two covered series.</p>}
    {rows.length>0&&<details><summary>Daily readings</summary>
      <RecordTable label="Daily volatility readings" rows={rows.slice().reverse()}
        columns={[['Date',r=>r.date],...keys.map(k=>[k,r=>r[k],'numeric'])]}>{row=><tr key={row.date}><td>{row.date}</td>{keys.map(k=><td key={k}>{row[k]?.toFixed(2)??'—'}</td>)}</tr>}</RecordTable>
    </details>}
  </section>;
}

function useEventBars(symbol,day,extended){
  const [state,set]=useState(null);
  const key=day+'-'+symbol+'-'+extended;
  useEffect(()=>{
    const controller=new AbortController();
    const from=addDays(day,-13);
    const path=extended?'trade-history?'+new URLSearchParams({symbol,interval:'5m',from,to:day,session:'extended'}):
      'intraday?'+new URLSearchParams({symbol});
    let busy=false;
    const stop=visiblePoll(async()=>{
      if(busy)return;
      busy=true;
      try{
        const response=await apiFetch('/api/market/'+path,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
        const body=await response.json();
        if(!response.ok||extended&&(body.from!==from||body.to!==day))throw Error();
        const result=chartSnapshot(symbol,'5m',body);
        if(!controller.signal.aborted)set({key,status:result.status,candles:result.candles});
      }catch{if(!controller.signal.aborted)set({key,status:'unavailable'});}
      finally{busy=false;}
    },300000);
    return ()=>{controller.abort();stop();};
  },[symbol,day,extended,key]);
  return state?.key===key?state:{status:'loading'};
}

export function IntradayReactions({events,now}){
  const [extended,include]=useState(false);
  const day=marketDay(now);
  const spy=useEventBars('SPY',day,extended),qqq=useEventBars('QQQ',day,extended);
  const {clockStamp,zoneLabel}=useDisplayTime();
  const rows=events.filter(e=>e.date&&Date.parse(e.date)<=now&&e.status!=='cancelled'&&e.impact==='High');
  return <><h3>Intraday changes after timed releases</h3>
    <label><input type="checkbox" checked={extended} onChange={e=>include(e.target.checked)}/> Include premarket and after-hours bars</label>
    <small>Yahoo Finance · SPY · {spy.status} · QQQ · {qqq.status} · From the completed five-minute bar ending at the scheduled release, in {zoneLabel}. Only contiguous available bars qualify. Missing periods stay blank.</small>
    {rows.length>0&&<RecordTable label="Intraday release reactions" rows={rows} columns={[
      ['Release',r=>r.title],['At',r=>r.date],
      ...[spy,qqq].flatMap((series,i)=>[5,15,30].map(m=>[(i?'QQQ':'SPY')+' +'+m+'m',
        e=>eventWindow(series.candles,Date.parse(e.date),m),'numeric']))
    ]}>{e=><tr key={e.id}><td>{e.title}</td><td>{clockStamp(e.date)}</td>
        {[spy,qqq].flatMap((series,i)=>[5,15,30].map(m=><td key={i+'-'+m}>{pct(eventWindow(series.candles,Date.parse(e.date),m))}</td>))}</tr>}</RecordTable>}
  </>;
}
export function RevenueHistory({event}){
  const revenue=useEarningsRevenue(event);
  return <small>Yahoo Finance · Revenue {formatEarningsRevenue(revenue.actual)} · Estimate {formatEarningsRevenue(revenue.estimate)} · Surprise {pct(revenueSurprise(revenue))} · {revenue.status==='stale'||!revenue.actual?revenueDetail(revenue):'Reported'}</small>;
}
