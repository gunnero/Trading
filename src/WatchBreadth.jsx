import {useState} from 'react';
import {ExchangeInternals} from './ExchangeInternals';
import {watchBreadth} from './data/watch-breadth.mjs';
import {useDisplayTime} from './DisplayTime';

export function WatchBreadth({watchlist,quotes,scan,now,interval}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const [open,toggle]=useState(false);
  const stats=watchBreadth(watchlist,quotes,scan,now);
  return <details className="cross-market" onToggle={event=>toggle(event.currentTarget.open)}>
    <summary><strong>Watchlist breadth</strong> · {stats.used?<><span className="green">{stats.up} up</span> · <span className="red">{stats.down} down</span> · {stats.flat} flat</>:'Waiting for regular-session quotes'} · {stats.used}/{stats.total} covered</summary>
    <div className="cross-list">{stats.indicators.map(({name,above,count})=><div key={name}>
      <b>Above {name.toUpperCase()}</b><strong>{count?above+'/'+count:'—'}</strong>
      <small>{count?Math.round(100*above/count)+'% of covered stocks':'No eligible closed candles'}</small>
    </div>)}</div>
    <p>{stats.day||'Schedule unavailable'} · {stats.used>0&&<>{clockTime(stats.first)}–{clockTime(stats.last)} {zoneLabel} · </>}
      {stats.sources.join(' / ')||'Source unavailable'} · May be delayed. Counts cover watchlist stocks and ADRs against the preceding close. Each indicator covers only scanned stocks with an available closed {interval==='source'?'source interval':interval} candle and reading.</p>
    {open&&<ExchangeInternals/>}
  </details>;
}
