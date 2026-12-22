import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {EyeSlash} from '@phosphor-icons/react';
import {useMarketChart,useMarketQuotes} from './useMarketData';
import {useOptions} from './useOptionChain';
import {readView} from './useDeskView';
import {PRIMARY_QUOTES,quotePrice,quoteStamp,quoteDelay,quoteTone} from './data/quotes.mjs';
import {chainClock,contractLabel,quoteState,spread} from './data/option-chain.mjs';
import {visiblePoll} from './visiblePoll';
import './private-desk.css';

const key='desk.market-only.v1';
const number=n=>Number.isFinite(n)?n.toFixed(2):'—';

function PublicChart({symbol}){
  const [frame,set]=useState('5m');
  const history=useMarketChart(symbol,frame);
  const bars=history.candles?.slice(-80).filter(c=>c.ohlc?.every(Number.isFinite))||[];
  const prices=bars.map(c=>c.ohlc[1]);
  const low=Math.min(...prices),high=Math.max(...prices);
  return <section>
    <div className="private-row"><h3>{symbol} · Recent closes</h3>
      <select aria-label="Private chart timeframe" value={frame} onChange={e=>set(e.target.value)}>
        {['2m','5m','15m','1h','4h'].map(f=><option key={f}>{f}</option>)}
      </select>
    </div>
    {prices.length>1?<>
      <svg role="img" aria-label={symbol+' '+frame+' closing prices, '+number(low)+' to '+number(high)} viewBox="0 0 800 190">
        <polyline points={prices.map((p,i)=>[i*796/(prices.length-1)+2,180-170*(p-low)/(high-low||1)].join(',')).join(' ')}
          stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round"/>
      </svg>
      <p>Low {number(low)} · High {number(high)} · Last {number(prices.at(-1))} · {history.provider||history.quote?.provider||'Source unavailable'} · {history.status==='ok'?'May be delayed':'Cached'} · {quoteStamp(history.quote)}</p>
      <small>Latest {prices.length} available bars. Gaps are skipped and the last bar can change.</small>
    </>:<p>{history.status==='loading'?'Loading chart…':'Chart unavailable.'}</p>}
  </section>;
}

function PublicContracts({tracked,now}){
  const pins=readView('trading-desk.pins.v1');
  const keys=[...new Set([tracked?.key,...(Array.isArray(pins)?pins.map(p=>p?.key):[])].filter(k=>typeof k==='string'&&k&&k.length<=128))].slice(0,8);
  const feed=useOptions(keys.length?'pins?'+new URLSearchParams(keys.map(k=>['key',k])):null,0,3000);
  const rows=feed.pins?.filter(p=>keys.includes(p.key)&&p.symbol&&p.expiry>=chainClock(now,p.symbol).first)||[];
  return <section><h3>IBKR · Contract prices</h3>
    {rows.length?rows.map(p=>{
      const status=quoteState(p,chainClock(now,p.symbol),now);
      return <div className="private-row" key={p.key}><strong>{contractLabel(p)} · {p.expiry}</strong>
        <span>{status}{status==='Live'&&' · Bid '+number(p.bid)+' · Ask '+number(p.ask)+' · Mid '+spread(p).mid.toFixed(3)}</span>
      </div>;
    }):<p>{keys.length&&feed.status==='loading'?'Checking quotes…':'No verified contract quotes available.'}</p>}
  </section>;
}

// Render only explicitly chosen public fields. Preserve drafts, selections and
// scroll positions in the inert workspace behind the native modal.
function PrivateView({tracked,exit}){
  const ref=useRef(null);
  const [symbol,choose]=useState('QQQ'),[showPins,pins]=useState(false),[confirm,ask]=useState(false);
  const [now,tick]=useState(Date.now);
  const quotes=useMarketQuotes([]);
  useEffect(()=>visiblePoll(()=>tick(Date.now()),1000),[]);
  useLayoutEffect(()=>{
    const dialog=ref.current;
    document.body.dataset.privateDesk='true';
    dialog.showModal();
    return ()=>{dialog.close();delete document.body.dataset.privateDesk;};
  },[]);
  return createPortal(<dialog className="private-desk" aria-label="Private trading mode" ref={ref}
    onCancel={event=>{event.preventDefault();ask(false);}} onKeyDown={e=>e.stopPropagation()}>
    <div className="private-inner">
      <header className="private-row">
        <h2>Private trading mode</h2>
        {confirm?<div className="private-row">
          <strong>Stop sharing this tab before revealing your desk.</strong>
          <button className="button secondary" onClick={()=>ask(false)}>Stay private</button>
          <button className="button primary" onClick={exit}>Reveal desk</button>
        </div>:<button className="button secondary" onClick={()=>ask(true)}>Exit private mode</button>}
      </header>
      <p>Market data only in this tab. Other tabs, windows and system notifications are outside this view.</p>
      <div className="private-grid">{PRIMARY_QUOTES.map(id=>{
        const result=quotes[id],q=result?.quote;
        const age=now-Date.parse(q?.observedAt);
        const state=q&&(result.status!=='ok'||q.live&&!(age>=-1000&&age<=30000)?'Cached':quoteDelay(q));
        const content=<><strong>{id} · {quotePrice(q)}</strong>
          {Number.isFinite(q?.changePercent)&&<span className={quoteTone(q)}>{number(q.changePercent)}%</span>}
          <small>{q?[q.provider,state,quoteStamp(q)].filter(Boolean).join(' · '):'Quote unavailable'}</small></>;
        return ['SPY','QQQ'].includes(id)?
          <button key={id} aria-pressed={symbol===id} onClick={()=>choose(id)}>{content}</button>:<div key={id}>{content}</div>;
      })}</div>
      <PublicChart symbol={symbol}/>
      <label><input type="checkbox" checked={showPins} onChange={e=>pins(e.target.checked)}/> Include tracked and pinned contract symbols and prices</label>
      {showPins&&<PublicContracts tracked={tracked} now={now}/>}
    </div>
  </dialog>,document.body);
}

export function PrivateDesk({tracked,closeMenu}){
  const [active,setActive]=useState(()=>{try{return sessionStorage.getItem(key)==='1';}catch{return false;}});
  function toggle(on){
    try{if(on)sessionStorage.setItem(key,'1');else sessionStorage.removeItem(key);}catch{/* Current page only */}
    closeMenu();
    setActive(on);
  }
  return <>
    <button type="button" className="nav-item" onClick={()=>toggle(true)}><EyeSlash size={20}/><span>Private trading mode</span></button>
    {active&&<PrivateView tracked={tracked} exit={()=>toggle(false)}/>}
  </>;
}
