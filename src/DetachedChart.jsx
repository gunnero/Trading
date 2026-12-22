import {useEffect,useMemo,useState} from 'react';
import {ChartSettingsProvider,ChartHeader,ChartLevels} from './ChartSettings';
import {DrawingProvider} from './ChartDrawings';
import {PriceChart} from './ChartCanvas';
import {useDisplayTime} from './DisplayTime';
import {useMarketChart} from './useMarketData';
import {useZoneRoles} from './ZoneRoles';
import {parseLevels,matchingInstrument} from './data/market';
import './detached-chart.css';

export function DetachedChart({marketKey,interval,initial}){
  const [frame,setFrame]=useState(interval);
  const [data,update]=useState(initial);
  const local={data,update,status:'local'};
  const sheet=useMemo(()=>parseLevels(data.levelText,data.levelSourceDates),[data.levelText,data.levelSourceDates]);
  const symbol=marketKey.split(':').at(-1);
  const futures=['NQ','ES'].includes(marketKey);
  const instrument=matchingInstrument({symbol,group:futures?'FUTURES':'STOCKS'},sheet);
  const roles=useZoneRoles(instrument,sheet.date,marketKey);
  const history=useMarketChart(marketKey,frame),quote=history.quote;
  const {clockStamp,zoneLabel}=useDisplayTime();
  const source=history.provider||quote?.provider||'Source unavailable';
  useEffect(()=>{document.title=marketKey+' · '+frame+' · Trading Desk';},[marketKey,frame]);
  return <ChartSettingsProvider workspace={local}><DrawingProvider workspace={local}>
    <main className="detached-chart" aria-label={marketKey+' independent chart'}>
      <p>Independent view · Changes stay in this window. Use Save chart to Journal for a permanent capture.</p>
      <section className="context-chart-panel">
        <ChartHeader symbol={marketKey} marketKey={marketKey} timeframe={frame} onTimeframe={setFrame} roles={roles}
          quote={quote} quoteResult={history} source={source} detached/>
        <ChartLevels scope={marketKey+'|'+frame} instrument={roles.instrument} date={instrument?.sourceDate||sheet.date} roles={roles} quoteDate={quote?.sessionDate}/>
        {history.candles?.length?<PriceChart symbol={symbol} drawingKey={marketKey} timeframe={frame} candles={history.candles}
          source={source} instrument={roles.instrument} indicators={history.indicators} price={quote?.price} percent={marketKey==='US10Y'}/>
          :<p role="status">{history.status==='loading'?'Loading chart…':history.message||'History unavailable'}</p>}
      </section>
      <p>{source} · {history.status==='stale'?'Cached / old':'May be delayed'}
        {Number.isFinite(Date.parse(history.fetchedAt))?' · Fetched '+clockStamp(history.fetchedAt)+' '+zoneLabel:''}
        {futures?' · Futures contracts can differ from your imported levels.':''}</p>
    </main>
  </DrawingProvider></ChartSettingsProvider>;
}
