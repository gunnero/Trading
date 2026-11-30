import {useEffect,useState} from 'react';
import {apiFetch} from './auth-client';
import {GridChart} from './Charts';
import {useDisplayTime} from './DisplayTime';
import {formatPrice} from './data/market';
import './ibkr-market-preview.css';

const quoteStatus={waiting:'Waiting for a live trade',live:'Live · last trade',stale:'Last trade is stale',
  'outside-session':'Outside the U.S. regular session',delayed:'IBKR reports delayed data',frozen:'IBKR reports frozen data',
  'delayed-frozen':'IBKR reports delayed frozen data','listing-unavailable':'Listing could not be verified','quote-unavailable':'Live quote unavailable'};
const historyStatus={waiting:'Waiting for 2-minute bars',unavailable:'2-minute bars unavailable',
  historical:'IBKR 2-minute history',updating:'IBKR 2-minute bars updating'};

export function IbkrMarketPreview(){
  const [feed,setFeed]=useState(null),[selected,setSelected]=useState('SPY');
  const {clockStamp,zoneLabel}=useDisplayTime();
  useEffect(()=>{
    const controller=new AbortController();
    let timer;
    async function refresh(){
      if(!document.hidden){
        try{
          const response=await apiFetch('/api/market/ibkr-preview',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(6000)])});
          if(response.status===404)return;
          if(!response.ok)throw Error();
          const data=await response.json();
          if(!['disabled','connecting','connected','unavailable'].includes(data.status)||!Array.isArray(data.instruments))throw Error();
          if(controller.signal.aborted)return;
          setFeed(data);
          if(data.status==='disabled')return;
        }catch{
          if(controller.signal.aborted)return;
          setFeed(previous=>previous&&{status:'unavailable',instruments:[]});
        }
      }
      if(!controller.signal.aborted)timer=setTimeout(refresh,5000);
    }
    refresh();
    return()=>{controller.abort();clearTimeout(timer);};
  },[]);
  if(!feed||feed.status==='disabled')return null;
  const chart=feed.instruments.find(item=>item.symbol===selected);
  return <section className="ibkr-market-preview" aria-label="IBKR market data preview">
    <h3>IBKR market data preview</h3>
    <p>SPY and QQQ · U.S. regular session · checks every 5 seconds while visible</p>
    {feed.status!=='connected'?<p role="status">{feed.status==='connecting'?'Connecting to IB Gateway…':'IB Gateway unavailable. Retrying automatically.'}{feed.connectionCode?` IBKR code ${feed.connectionCode}.`:''}</p>:<>
      <div className="ibkr-preview-quotes" role="group" aria-label="Select a preview chart">
        {feed.instruments.map(item=><button className="button outline" key={item.symbol} aria-pressed={selected===item.symbol} onClick={()=>setSelected(item.symbol)}>
          <strong>{item.symbol} <span>{item.quote?`$${formatPrice(item.quote.price)}`:'—'}</span></strong>
          <small>{quoteStatus[item.status]}</small>
          {item.quote&&<small>{clockStamp(item.quote.observedAt)} {zoneLabel}</small>}
        </button>)}
      </div>
      {chart&&<>
        {chart.candles.length>0&&<GridChart symbol={chart.symbol} timeframe="2m" candles={chart.candles} provider="IBKR"/>}
        <p role="status">{chart.symbol} · {historyStatus[chart.historyStatus]}{chart.developing?' · Latest bar unconfirmed':''}
          {chart.lastCompletedAt&&<> · Last confirmed close {clockStamp(chart.lastCompletedAt)} {zoneLabel}</>}
          {chart.issueCode&&<> · IBKR code {chart.issueCode}</>}
        </p>
      </>}
    </>}
  </section>;
}
