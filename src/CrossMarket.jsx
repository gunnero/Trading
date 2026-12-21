import {useDisplayTime} from './DisplayTime';
import {useMarketQuotes} from './useMarketData';
import {crossMarket,marketKeys} from './data/cross-market.mjs';
import './cross-market.css';

const empty=[];
export function ChainAlignment({now}){
  const quotes=useMarketQuotes(empty,false,marketKeys,true,false,{view:'overview'});
  return <CrossMarket quotes={quotes} now={now}/>;
}
export function CrossMarket({quotes,now}){
  const {rows,summary,count}=crossMarket(quotes,now);
  const {clockStamp,zoneLabel}=useDisplayTime();
  return <details className="cross-market">
    <summary><strong>Cross-market</strong> · {summary} · {count}/5 current</summary>
    <div className="cross-list">
      {rows.map(r=><div key={r.key}>
        <b>{r.key}</b>
        <strong className={r.state!=='Live'?'muted':r.change>0?'green':r.change<0?'red':''}>
          {Number.isFinite(r.change)?(r.change>0?'+':'')+r.change.toFixed(2)+'%':'—'}
        </strong>
        <span className={r.state==='Live'?'':'amber'}>{r.state}</span>
        <small>{r.provider||'No feed'} {r.contract!==r.key&&r.contract} {Number.isFinite(r.stamp)&&'· '+clockStamp(r.stamp)}</small>
      </div>)}
    </div>
    <p>Day change from each feed’s reference close. Alignment requires QQQ, SPY, NQ and ES moving together with VIX moving opposite. Only live readings within 90 seconds during regular U.S. hours count. Futures and ETF sessions can differ. Times in {zoneLabel}.</p>
  </details>;
}
