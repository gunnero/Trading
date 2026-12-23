import {Boards,GlobalQuotes,VolatilityHistory,ComparisonLines,IntradayReactions,RevenueHistory} from './MarketDashboard';
import {appendBreadth,matchedSeries} from './data/market-dashboard.mjs';
import {earningsMatches,earningsNumber} from './data/earnings.mjs';
import {Fragment,useEffect,useState} from 'react';
import {PageHeader} from './PageHeader';
import {marketRead} from './market-read';
import {visiblePoll} from './visiblePoll';
import {useFeed} from './Feeds';
import {readView,writeView} from './useDeskView';
import {useDisplayTime} from './DisplayTime';
import {chartSnapshot} from './data/market-integrity.mjs';
import {SECTOR_ETFS} from './data/sector-etfs.mjs';
import {watchBreadth} from './data/watch-breadth.mjs';
import {correlation,realizedVol,dailyChanges,cumulativeChange} from './data/market-research.mjs';
import {listingQuote,quotePrice,isExtendedQuote,quoteDelay} from './data/quotes.mjs';
import {marketDay,addDays,eventDay} from './data/calendar.mjs';
import {CatalystList} from './MarketReminders';
import './private-records.css';
import './markets-home.css';

const symbols=['SPY','QQQ','ES','NQ','VIX','US10Y'];
const pct=n=>Number.isFinite(n)?n.toFixed(2)+'%':'—';
const tone=n=>n>0?'green':n<0?'red':'muted';
const blank=new Map();
function useReturns(keys){
  const [state,apply]=useState({});
  const key=keys.join(',');
  useEffect(()=>{
    if(!key)return;
    const controller=new AbortController();
    let busy=false;
    const stop=visiblePoll(async()=>{
      if(busy)return;
      busy=true;
      const queue=key.split(',');
      async function read(){
        while(queue.length&&!controller.signal.aborted&&!document.hidden){
          const symbol=queue.shift();
          let data;
          try{
            const response=await marketRead('/api/market/chart?'+new URLSearchParams({symbol,interval:'D',view:'history'}),
              {signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])});
            const result=chartSnapshot(symbol,'D',response);
            data={values:dailyChanges(result.candles),status:result.status};
          }catch{data={status:'unavailable',values:blank};}
          if(!controller.signal.aborted)apply(old=>({...old,[symbol]:data}));
        }
      }
      await Promise.all([read(),read()]);busy=false;
    },900000,()=>false);
    return ()=>{controller.abort();stop();};
  },[key]);
  return state;
}

function History({daily,symbols,period,choose}){
  const returns=k=>daily[k]?.values||blank;
  return <section className="panel record-panel market-panel">
    <div className="record-line"><h2>Correlation & volatility</h2>
      <select aria-label="Return window" value={period} onChange={e=>choose(+e.target.value)}>
        {[10,20,60].map(n=><option value={n} key={n}>{n} observations</option>)}
      </select>
    </div>
    <div className="record-table"><table><thead><tr><th>Series</th>{symbols.map(k=><th key={k}>{k}</th>)}<th>Realized</th><th>Last close</th></tr></thead>
      <tbody>{symbols.map(k=><tr key={k}><td>{k}</td>
        {symbols.map(other=>{
          const n=correlation(returns(k),returns(other),period);
          return <td key={other} className={tone(n)}>{n?.toFixed(2)??'—'}</td>;
        })}
        <td>{pct(realizedVol(returns(k),period))}</td>
        <td>{[...returns(k).keys()].at(-1)||'—'} · {daily[k]?.status||'loading'}</td></tr>)}</tbody>
    </table></div>
    <small>Yahoo Finance · Pearson correlations of daily percentage changes with matching start and end dates. Realized volatility uses sample log returns scaled by √252. US10Y uses changes in yield relative to its prior level. VIX is an implied volatility index. Its realized column measures changes in that index.</small>
  </section>;
}

function SectorMap(){
  const [open,show]=useState(false),[period,choose]=useState(5);
  const daily=useReturns(open?SECTOR_ETFS.map(e=>e.id):[]);
  return <details className="panel market-panel" onToggle={e=>show(e.target.open)}>
    <summary>Sector performance · US sector ETFs</summary>
    <div className="record-line">{[1,5,21,63].map(n=><button key={n} className="button secondary" aria-pressed={period===n}
      onClick={()=>choose(n)}>{n} sessions</button>)}</div>
    <div className="market-tiles">{SECTOR_ETFS.map(item=>{
      const result=daily[item.id],values=result?.values||blank;
      const n=cumulativeChange(values,period);
      return <div key={item.id} className={tone(n)} style={{'--heat':Math.min(30,5+Math.abs(n)*2)+'%'}}>
        <strong>{item.symbol} · {pct(n)}</strong><span>{item.sector}</span>
        <small>{[...values.keys()].at(-1)} · {result?.status||'loading'}</small>
      </div>;
    })}</div>
    <small>Yahoo Finance · Available completed daily closes, price return only.</small>
  </details>;
}

function Participation({watchlist,quotes,now}){
  const stats=watchBreadth(watchlist,quotes,{byKey:{}},now);
  const [samples,save]=useState(()=>{
    try{const rows=JSON.parse(sessionStorage.getItem('desk.watch-participation'));
      if(Array.isArray(rows))return rows.filter(r=>r&&Number.isFinite(r.last)).slice(-420);
    }catch{}
    return [];
  });
  const history=samples.filter(r=>r.day===stats.day);
  const {clockTime,clockStamp,zoneLabel}=useDisplayTime();
  const {day,last,up,down,flat,used,total}=stats;
  useEffect(()=>{
    if(!used)return;
    save(old=>appendBreadth(old,{day,last,up,down,flat,used,total}));
  },[day,last,up,down,flat,used,total]);
  useEffect(()=>{
    if(samples.length)try{sessionStorage.setItem('desk.watch-participation',JSON.stringify(samples));}catch{}
  },[samples]);
  const movers=watchlist.map(item=>[item,listingQuote(item,quotes)]).filter(([,r])=>
    r?.status==='ok'&&isExtendedQuote(r.quote)&&r.quote.sessionDate===marketDay(now)&&Number.isFinite(r.quote.changePercent))
    .sort((a,b)=>Math.abs(b[1].quote.changePercent)-Math.abs(a[1].quote.changePercent));
  return <section className="panel record-panel market-panel">
    <h2>Watchlist participation</h2>
    <p>{day} · {used}/{total} stocks & ADRs · <strong className="green">{up} advancing</strong> · <strong className="red">{down} declining</strong> · {flat} unchanged</p>
    <small>Regular-session change against the previous close · {stats.sources.join(' / ')||'No readings'} · Sampled while Markets is open in this tab · {zoneLabel}</small>
    <details><summary>Participation history · {history.length} observations</summary>
      {history.slice().reverse().map(r=><div key={r.last} className="record-line">{clockTime(r.last)}
        <meter min="0" max={r.used} value={r.up}/>{r.up} up · {r.down} down · {r.flat} flat · {r.used}/{r.total} covered</div>)}
    </details>
    <h3>Extended-hours movers</h3>
    {movers.slice(0,12).map(([item,{quote:q}])=><div className="record-line" key={item.id}>
      <b>{item.symbol}</b><strong className={tone(q.changePercent)}>{pct(q.changePercent)}</strong>
      <span>{q.provider} · {quoteDelay(q)} · {clockStamp(q.observedAt)}</span></div>)}
    {!movers.length&&<small>No premarket or after-hours readings for today.</small>}
  </section>;
}

function EarningsReactions({now,watchlist}){
  const [open,expand]=useState(false),[key,choose]=useState('');
  const day=marketDay(now);
  const feed=useFeed('/api/earnings?'+new URLSearchParams({from:addDays(day,-20),to:day}),open);
  const matches=earningsMatches(feed.data?.events||[],watchlist).filter(r=>r.watchEntries.length===1&&earningsNumber(r.epsActual)!=null);
  const listing=matches.some(r=>r.watchEntries[0].id===key)?key:matches[0]?.watchEntries[0].id;
  const prices=useReturns(open&&listing?[listing]:[])[listing];
  return <details className="panel market-panel" onToggle={e=>expand(e.target.open)}>
    <summary>Watchlist earnings surprises · 21 days</summary>
    <p>Nasdaq EPS compared with consensus · {feed.status} · <a href="#markets/earnings">Revenue comparisons</a></p>
    {!matches.length?<p>No covered EPS reports.</p>:<>
      <select aria-label="Earnings reaction listing" value={listing} onChange={e=>choose(e.target.value)}>
        {[...new Set(matches.map(r=>r.watchEntries[0].id))].map(id=><option key={id}>{id}</option>)}
      </select>
      {matches.filter(r=>r.watchEntries[0].id===listing).map(r=>{
        const expected=earningsNumber(r.epsForecast);
        const move=[...prices?.values||[]].find(([date,row])=>r.window==='after'?row.prior===r.date:date===r.date);
        return <div key={r.id}><p>{r.date} · EPS {r.epsActual} · Forecast {r.epsForecast??'—'} · Difference {expected===null?'—':(earningsNumber(r.epsActual)-expected).toFixed(3)}
          {' · '}Close change {pct(move?.[1].pct)} {move?.[0]} · Yahoo Finance {prices?.status||'loading'}</p>
          <RevenueHistory event={r}/></div>;
      })}
      <small>Uses the next close for after-market reports and the same date for other windows. Changes can reflect other events.</small>
    </>}
  </details>;
}

function Observations({daily,now}){
  const [show,open]=useState(false);
  const sentiment=useFeed('/api/sentiment/details',show);
  const events=useFeed('/api/calendar?'+new URLSearchParams({from:addDays(marketDay(now),-13),to:marketDay(now)}),show);
  const points=sentiment.data?.history?.data?.points||[];
  const lookup=(k,date)=>daily[k]?.values.get(date);
  const matches=points.filter(p=>['SPY','QQQ','VIX'].some(k=>lookup(k,p.date))).sort((a,b)=>a.date.localeCompare(b.date)).slice(-30);
  const aligned=matchedSeries(matches,daily,['SPY','QQQ','VIX']).map(p=>({date:p.date,Score:p.score,
    SPY:lookup('SPY',p.date).close,QQQ:lookup('QQQ',p.date).close,VIX:lookup('VIX',p.date).close}));
  return <details className="panel market-panel" onToggle={e=>open(e.target.open)}>
    <summary>Event reactions & sentiment history</summary>
    <p>US high-impact releases · {events.status} · Yahoo Finance close-to-close changes on release dates. These changes include other events.</p>
    {(events.data?.events||[]).filter(e=>e.impact==='High'&&e.status!=='cancelled').map(e=><p key={e.id}>{eventDay(e)} · {e.title} · SPY {pct(lookup('SPY',eventDay(e))?.pct)} · QQQ {pct(lookup('QQQ',eventDay(e))?.pct)}</p>)}
    {!events.data?.events?.some(e=>e.impact==='High')&&<p>No covered releases in the last 14 days.</p>}
    {show&&<IntradayReactions events={events.data?.events||[]} now={now}/>}
    <h3>Fear &amp; Greed · {sentiment.status}</h3>
    <ComparisonLines rows={aligned} keys={['Score','SPY','QQQ','VIX']} normalize
      title="Change from first common date · Score in points, prices and VIX in percent · Latest levels below"/>
    <div className="record-table"><table><thead><tr><th>Date</th><th>Score</th><th>SPY</th><th>QQQ</th><th>VIX</th></tr></thead>
      <tbody>{matches.slice().reverse().map(p=><tr key={p.date}><td>{p.date}</td><td><meter max="100" value={p.score}/> {p.score}</td>
        {['SPY','QQQ','VIX'].map(k=><td key={k}>{lookup(k,p.date)?.close.toFixed(2)??'—'}</td>)}</tr>)}</tbody></table></div>
    {!matches.length&&<p>No overlapping dated observations.</p>}
  </details>;
}

const storage='trading-desk.market-pins.v1';
const pins=['SPY','QQQ','VIX','VIX1D','VXN','DXY','US10Y','US2Y','NQ','ES','NYMEX:CL1!','COMEX:GC1!'];
export default function MarketsHome({quotes,watchlist,marketContext,briefing}){
  const universe=[...symbols,'VXN','VIX1D'];
  const daily=useReturns(universe);
  const [period,choose]=useState(20),[compare,pair]=useState(symbols);
  const {clockStamp}=useDisplayTime();
  const [selected,set]=useState(()=>{
    const list=readView(storage);
    return Array.isArray(list)?pins.filter(k=>list.includes(k)):['SPY','QQQ','VIX','US10Y'];
  });
  function toggle(k){
    const next=selected.includes(k)?selected.filter(item=>item!==k):[...selected,k];
    set(next);writeView(storage,next);
  }
  const panels={
    'World markets':<GlobalQuotes/>,
    'Market overview':marketContext,
    'Correlation':<History daily={daily} symbols={compare} period={period} choose={choose}/>,
    'Volatility':<VolatilityHistory daily={daily}/>,
    'Sectors':<SectorMap/>,
    'Participation':<Participation watchlist={watchlist} quotes={quotes} now={briefing.now}/>,
    'Catalysts':<CatalystList briefing={briefing} watchlist={watchlist}/>,
    'Earnings':<EarningsReactions watchlist={watchlist} now={briefing.now}/>,
    'Events & sentiment':<Observations daily={daily} now={briefing.now}/>
  };
  const [order,arrange]=useState(()=>Object.keys(panels));
  function apply(board){
    set(board.pins);writeView(storage,board.pins);pair(board.compare);choose(board.period);arrange(board.panels);
  }
  return <div className="markets-home record-panel">
    <PageHeader title="Markets" description="Indices, futures, funds and US yields"/>
    <Boards profile={{period,panels:order,pins:selected,compare}} panels={Object.keys(panels)} pins={pins} symbols={universe} apply={apply}/>
    <details><summary>Customize pinned markets</summary><div className="record-line">
      {pins.map(k=><label key={k}><span><input type="checkbox" checked={selected.includes(k)} onChange={()=>toggle(k)}/> {k}</span></label>)}
    </div></details>
    <div className="market-tiles">{selected.map(k=>{
      const result=quotes[k],q=result?.quote;
      return <div key={k}><strong>{k} · {quotePrice(q)}</strong><span className={tone(q?.change)}>{pct(q?.changePercent)}</span>
        <small>{q?q.provider+' · '+(result.status==='stale'?'Cached':quoteDelay(q))+' · '+(q.observedAt?clockStamp(q.observedAt):q.sessionDate):result?.status||'Unavailable'}</small></div>;
    })}</div>
    {order.map(key=><Fragment key={key}>{panels[key]}</Fragment>)}
  </div>;
}
