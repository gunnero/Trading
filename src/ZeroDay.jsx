import {useDisplayTime} from './DisplayTime';
import {useMarketQuotes} from './useMarketData';
import {useZoneRoles} from './ZoneRoles';
import {useSetupData} from './useStockSetup';
import {moveSession} from './data/daily-move.mjs';
import {screenZeroDay} from './data/zero-day.mjs';
import {formatPrice} from './data/market';

const noWatchlist=[];
export function ZeroDay({symbol,chain,now,instrument,levelDate,setupData,onInspect}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const session=moveSession(now),day=session?.target.day;
  const active=!!(session?.regular&&chain.status==='ready'&&chain.symbol===symbol&&chain.expiry===day);
  const quotes=useMarketQuotes(noWatchlist,false,[symbol,'ES','NQ',symbol==='SPY'?'VIX':'VXN'],active,false,{view:'overview'});
  const roles=useZoneRoles(instrument,levelDate,symbol,active);
  const independent=useSetupData(symbol,'2m',day,active&&!!instrument&&levelDate===day&&!setupData);
  const result=screenZeroDay({symbol,chain,now,quotes,instrument,roles,levelDate,data:setupData||independent});
  const {leg,label,reason}=result;
  return <section className="oc-day" aria-label={symbol+' 0DTE paper screen'}>
    <div className="oc-line">
      <div className="oc-actions"><strong>0DTE · Paper review</strong>
        <strong className={leg?(leg.right==='C'?'green':'red'):'amber'}>{leg?symbol+' $'+formatPrice(leg.strike)+' '+label:label}</strong>
        <small>{reason}</small>
      </div>
      {leg&&<button type="button" className="button secondary" onClick={()=>onInspect(leg)}>Inspect contract</button>}
    </div>
    {leg&&<>
      <div className="oc-day-prices">
        <span>Expires <strong>{leg.expiry}</strong></span>
        <span>Bid / ask <strong>${formatPrice(leg.bid)} / ${formatPrice(leg.ask)}</strong></span>
        <span>One contract at ask <strong>${formatPrice(result.premium)}</strong></span>
        <span>Expiration breakeven <strong>${formatPrice(result.breakeven)}</strong></span>
        <span>Delta <strong>{leg.model.delta.toFixed(2)}</strong></span>
        <span>Spread <strong>{result.width.percent.toFixed(1)}%</strong></span>
      </div>
      <small>Full premium at risk · before fees · IBKR · oldest quote, size or model input {journalStamp(result.asOf)} {zoneLabel} · {result.interest.count} paired strikes · {result.limit.name} ${formatPrice(result.limit.value)}
        {result.delayedContext?' · Some market context may be delayed.':''}</small>
    </>}
    <details><summary>Screening rules and risk</summary>
      <p>Today’s New York expiry only. A confirmed 2m saved-zone retest must agree with the ETF, ES, NQ, EMA and VWAP. Screening stops 30 minutes before the regular close, including early closes.</p>
      <p>Checks the nearest strike and the adjacent strike on the in-the-money side. Requires live two-sided size, quotes and model data within 15 seconds, absolute delta 0.40–0.65 and spread up to 5% of midpoint. Prefers delta closest to 0.50, then a narrower spread.</p>
      <p>Needs five paired strikes. Breakeven must fall before the nearest opposing zone, applicable open interest wall or expected range edge. Those levels are estimates. The full premium can be lost. Calculations exclude fees and slippage. Broker cutoffs may be earlier.</p>
    </details>
  </section>;
}
