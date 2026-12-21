import {memo} from 'react';
import {ChartHeader,ChartLevels,useSavedTimeframe} from './ChartSettings';
import {PriceChart} from './Charts';
import {useMarketChart} from './useMarketData';
import {useZoneRoles} from './ZoneRoles';
import {matchingInstrument} from './data/market.js';
import {useDisplayTime} from './DisplayTime';

export const ChainChart=memo(function ChainChart({entry,marketKey,sheet}){
  const [frame,setFrame]=useSavedTimeframe(marketKey);
  const primary=frame==='2m'&&['SPY','QQQ'].includes(marketKey);
  const history=useMarketChart(marketKey,frame,true,primary?5000:60000,{view:primary?'overview':undefined});
  const roles=useZoneRoles(matchingInstrument(entry,sheet),sheet.date,marketKey);
  const provider=history.provider==='IBKR'?'IBKR':'Yahoo Finance';
  const {clockStamp,zoneLabel}=useDisplayTime();
  const last=history.candles?.at(-1);
  return <section className="oc-underlying chart-panel" aria-label={entry.symbol+' underlying chart'}>
    <ChartHeader symbol={entry.symbol} source={last?provider:'Waiting for data'} marketKey={marketKey}
      timeframe={frame} onTimeframe={setFrame} roles={roles}/>
    <ChartLevels scope={marketKey+'|'+frame} instrument={roles.instrument} date={sheet.date} roles={roles} quoteDate={last?.date}/>
    {last?<PriceChart symbol={entry.symbol} drawingKey={marketKey} timeframe={frame} candles={history.candles}
      instrument={roles.instrument} source={provider} indicators={history.indicators}/>:
      <p role="status">{history.status==='loading'?'Loading underlying chart…':history.message||'Chart unavailable'}</p>}
    {last&&<small>{history.status==='stale'?'Cached · ':''}{history.liveFallback?'IBKR unavailable · ':''}
      {provider} · Regular session · {Number.isFinite(last.timestamp)?'Last bar '+clockStamp(last.timestamp*1000)+' '+zoneLabel:last.date}
      {provider==='Yahoo Finance'?' · May be delayed':''}</small>}
  </section>;
});
