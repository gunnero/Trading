import {OpeningChart} from './OpeningChart';
import {isEquityKey} from './data/instruments.mjs';
import {lazy, memo, Suspense} from 'react';
export {Sparkline} from './Sparkline';

// The chart engine is downloaded only when a price/yield chart is opened.
const Candles=lazy(()=>import('./ChartCanvas').then(module=>({default:module.PriceChart})));
const Treasury=lazy(()=>import('./ChartCanvas').then(module=>({default:module.TreasuryHistoryChart})));
const Loading=()=> <div className="chart-loading" role="status">Loading chart…</div>;
export const PriceChart=memo(function PriceChart(props){
  const listing=props.drawingKey||props.symbol;
  const render=ranges=><Suspense fallback={<Loading/>}><Candles {...props} opening={ranges}/></Suspense>;
  return isEquityKey(listing)&&['2m','5m','15m','30m','1h','4h'].includes(props.timeframe)
    ?<OpeningChart key={listing} listing={listing} symbol={props.symbol} history={props.intraday}>{render}</OpeningChart>
    :render([]);
});
export const TreasuryHistoryChart=memo(function TreasuryHistoryChart(props){return <Suspense fallback={<Loading/>}><Treasury {...props}/></Suspense>;});

const GridCandles=lazy(()=>import('./ChartCanvas').then(module=>({default:module.GridChart})));
export const GridChart=memo(function GridChart(props){return <Suspense fallback={<Loading/>}><GridCandles {...props}/></Suspense>;});
