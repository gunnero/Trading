import {useState} from 'react';
import {useMarketChart} from './useMarketData';
import {useDisplayTime} from './DisplayTime';
import {formatPrice} from './data/market';
import './session-grid.css';

const frames=['2m','5m','15m','30m','1h'];
function Plot({symbol,chart,times,at,point}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const bars=new Map(chart.candles?.map(c=>[c.timestamp,c]));
  const rows=times.map(t=>bars.get(t)),visible=rows.filter(Boolean);
  const low=Math.min(...visible.map(c=>c.ohlc[2])),high=Math.max(...visible.map(c=>c.ohlc[3]));
  const step=600/times.length,x=i=>(i+.5)*step;
  const y=value=>high===low?90:8+164*(high-value)/(high-low);
  const current=rows[at];
  const provider=chart.provider||chart.quote?.provider;
  function move(e){
    const box=e.currentTarget.getBoundingClientRect();
    const index=Math.floor((e.clientX-box.left)*rows.length/box.width);
    point(times[Math.min(rows.length-1,Math.max(index,0))]);
  }
  return <article aria-label={symbol+' synchronized chart'}>
    <header><strong>{symbol}</strong><small>{provider} {chart.status==='stale'?'· Cached':chart.status==='ok'?'· May be delayed':''}</small></header>
    {visible.length?<div className="linked-plot">
      <svg viewBox="0 0 600 180" preserveAspectRatio="none" onPointerMove={move} onPointerDown={move}
        role="img" aria-label={symbol+' · '+visible.length+' bars'}>
        {[30,90,150].map(n=><path key={n} d={'M0 '+n+'h600'} stroke="var(--chart-grid)"/>)}
        {rows.map((bar,i)=>{
          if(!bar)return null;
          const [open,close,min,max]=bar.ohlc,width=Math.min(step*.66,18);
          const color=open<=close?'var(--green)':'var(--red)';
          return <g key={bar.timestamp} opacity={bar.partial ? .55 : 1}>
            <path d={'M'+x(i)+' '+y(min)+'V'+y(max)} stroke={color} vectorEffect="non-scaling-stroke"/>
            <rect x={x(i)-width/2} y={y(Math.max(open,close))} width={width} height={Math.max(1,Math.abs(y(open)-y(close)))} fill={color}/>
          </g>;
        })}
        <path d={'M'+x(at)+' 0v180'} stroke="var(--primary)" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      </svg>
      <div><span>{formatPrice(high)}</span><span>{formatPrice(low)}</span></div>
    </div>:<p>{chart.status==='loading'?'Loading…':'No bars in this window'}</p>}
    <div className="linked-value">{current?['O','C','L','H'].map((label,i)=><span key={label}>{label} {formatPrice(current.ohlc[i])}</span>):'No candle at this time'}
      {current?.partial&&<span>Partial</span>}</div>
    <small>{Number.isFinite(Date.parse(chart.fetchedAt))?'Fetched '+clockStamp(chart.fetchedAt)+' '+zoneLabel:chart.message}</small>
  </article>;
}

function Grid({frame}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const spy=useMarketChart('SPY',frame),qqq=useMarketChart('QQQ',frame);
  const es=useMarketChart('ES',frame),nq=useMarketChart('NQ',frame);
  const charts={SPY:spy,QQQ:qqq,ES:es,NQ:nq};
  const all=[...new Set(Object.values(charts).flatMap(c=>c.candles?.map(b=>b.timestamp)||[]))].sort((a,b)=>a-b);
  const [width,zoom]=useState(60),[until,end]=useState(null),[cursor,point]=useState(null);
  if(!all.length)return <p>{Object.values(charts).some(c=>c.status==='loading')?'Loading synchronized charts…':'Chart histories unavailable.'}</p>;
  const span=Math.min(width,all.length);
  const offset=Math.max(span-1,until===null?all.length-1:all.findLastIndex(t=>t<=until));
  const times=all.slice(offset-span+1,offset+1);
  const at=times.includes(cursor)?times.indexOf(cursor):times.length-1;
  const stamp=clockStamp(times[at]*1000)+' '+zoneLabel;
  return <>
    <div className="linked-controls">
      <button type="button" className="button" disabled={span<=10} onClick={()=>zoom(Math.max(10,Math.floor(span/2)))}>Zoom in</button>
      <button type="button" className="button" disabled={span===all.length} onClick={()=>zoom(Math.min(all.length,span*2))}>Zoom out</button>
      <label>Window <input type="range" min={span-1} max={all.length-1} value={offset}
        aria-label="End of chart window" onChange={e=>end(all[Number(e.target.value)])}/></label>
      <button type="button" className="text-button" onClick={()=>{point(null);end(null);zoom(60);}}>Reset charts</button>
    </div>
    <div className="linked-grid">{Object.entries(charts).map(([symbol,chart])=>
      <Plot key={symbol} symbol={symbol} chart={chart} at={at} times={times} point={point}/>)}</div>
    <label className="linked-cursor">{stamp}<input type="range" aria-label="Synchronized chart cursor"
      aria-valuetext={stamp} min="0" max={span-1} value={at} onChange={e=>point(times[Number(e.target.value)])}/></label>
    <p>Times match exact candle starts across all four charts. Each chart scales prices independently. Missing bars stay blank. Futures hours and contract bases can differ from the ETFs.</p>
  </>;
}

export function SessionGrid(){
  const [open,set]=useState(false),[frame,change]=useState('5m');
  return <details className="cross-market" onToggle={e=>set(e.currentTarget.open)}>
    <summary><strong>Linked charts</strong> · SPY, QQQ, ES and NQ</summary>
    {open&&<>
      <label className="linked-controls">Interval <select aria-label="Linked chart interval" value={frame} onChange={e=>change(e.target.value)}>
        {frames.map(id=><option key={id}>{id}</option>)}
      </select></label>
      <Grid key={frame} frame={frame}/>
    </>}
  </details>;
}
