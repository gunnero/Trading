import {linkedClose} from './data/linked-close.mjs';
import {contractLabel} from './data/option-chain.mjs';
import {memo,useState} from 'react';
import {ChartHeader,ChartLevels,useSavedTimeframe} from './ChartSettings';
import {PriceChart} from './Charts';
import {useMarketChart} from './useMarketData';
import {useDisplayTime} from './DisplayTime';

export const ChainChart=memo(function ChainChart({flow,active,premium,intraday,entry,marketKey,roles}){
  const [frame,setFrame]=useSavedTimeframe(marketKey);
  const primary=frame==='2m'&&['SPY','QQQ'].includes(marketKey);
  const history=useMarketChart(marketKey,frame,true,primary?5000:60000,{view:primary?'overview':undefined});
  const provider=history.provider==='IBKR'?'IBKR':'Yahoo Finance';
  const {clockStamp,zoneLabel}=useDisplayTime();
  const last=history.candles?.at(-1);
  const [cursor,setCursor]=useState(null);
  const candles=history.candles||[];
  const index=candles.findIndex(c=>c.timestamp===cursor);
  const linked=index>=0&&active&&linkedClose(candles[index],frame,premium,active.key,Date.now());
  return <section className="oc-underlying chart-panel" aria-label={entry.symbol+' underlying chart'}>
    <ChartHeader symbol={entry.symbol} source={last?provider:'Waiting for data'} marketKey={marketKey}
      timeframe={frame} onTimeframe={setFrame} roles={roles}/>
    <ChartLevels scope={marketKey+'|'+frame} instrument={roles.instrument} date={roles.date} roles={roles} quoteDate={last?.date}/>
    {last&&active&&<div className="oc-linked">
      <strong>{contractLabel(active)} · {active.expiry}</strong>
      {['D','W','M'].includes(frame)?<span>Select an intraday interval to link premiums.</span>:<>
        <span>{linked?clockStamp(linked.end*1000)+' '+zoneLabel+' · '+(linked.reason||
          'Underlying $'+linked.underlying.toFixed(2)+' · Premium $'+linked.price.toFixed(2)+(premium.status!=='ok'?' · Cached':'')):'Hover or tap a candle for the matching premium close.'}</span>
        <input type="range" aria-label="Linked contract candle" min="0" max={candles.length-1} value={index<0?candles.length-1:index}
          onChange={e=>setCursor(candles[+e.target.value].timestamp)}/>
      </>}
    </div>}
    {last?<PriceChart events={flow?.status==='ready'?{prints:flow.rows,listing:marketKey,briefing:{now:flow.at,calendar:{},earnings:{},news:{}}}:null} onCandle={active?setCursor:undefined} intraday={intraday} symbol={entry.symbol} drawingKey={marketKey} timeframe={frame} candles={history.candles}
      instrument={roles.instrument} source={provider} indicators={history.indicators}/>:
      <p role="status">{history.status==='loading'?'Loading underlying chart…':history.message||'Chart unavailable'}</p>}
    {last&&<small>{history.status==='stale'?'Cached · ':''}{history.liveFallback?'IBKR unavailable · ':''}
      {provider} · Regular session · {Number.isFinite(last.timestamp)?'Last bar '+clockStamp(last.timestamp*1000)+' '+zoneLabel:last.date}
      {provider==='Yahoo Finance'?' · May be delayed':''}</small>}
  </section>;
});
