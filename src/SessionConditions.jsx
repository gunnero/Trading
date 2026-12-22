import {RelativeStrength} from './RelativeStrength';
import {useState} from 'react';
import {useMarketChart} from './useMarketData';
import {useDisplayTime} from './DisplayTime';
import {sessionConditions} from './data/session-conditions.mjs';

function Evidence(){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const spy=useMarketChart('SPY','5m'),qqq=useMarketChart('QQQ','5m');
  const data=sessionConditions(spy,qqq,Date.now());
  if(!data)return <p>{[spy,qqq].some(c=>c.status==='loading')?'Checking completed candles…':
    'Waiting for at least six matching 5-minute candles from the regular open. Gaps or stale history pause the comparison.'}</p>;
  return <>
    <div className="condition-caption"><strong>{data.state}</strong> · Last {data.minutes} min through {clockStamp(data.through)} {zoneLabel} · May be delayed</div>
    <div className="cross-list">{data.rows.map(row=><div key={row.symbol}>
      <b>{row.symbol}</b><strong>{row.state}</strong>
      <span>Move {row.change.toFixed(2)}% · Range {row.range.toFixed(2)}%</span>
      <small>{row.provider||'Source unavailable'} · Path efficiency {(row.efficiency*100).toFixed(0)}%</small>
    </div>)}</div>
    <RelativeStrength data={data} key={data.rows[0].bars[0].timestamp}/>
    <p>These descriptive rules use up to 12 completed 5-minute candles. Volatile means a high–low range of at least 1% of the starting price. Otherwise, trending requires a move of at least 0.2% and 65% efficiency. Ranging means 30% efficiency or less. Other readings and disagreements are mixed. Efficiency divides absolute net movement by total movement through the closes. The last completed session is used outside market hours.</p>
  </>;
}
export function SessionConditions(){
  const [open,set]=useState(false);
  return <details className="cross-market" onToggle={e=>set(e.currentTarget.open)}>
    <summary><strong>Market conditions</strong> · SPY and QQQ</summary>
    {open&&<Evidence/>}
  </details>;
}
