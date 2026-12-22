import {PairMove} from "./PairMove";
import {useDisplayTime} from './DisplayTime';
import {useMarketQuotes} from './useMarketData';
import {useSetupData} from './useStockSetup';
import {daysToExpiry,chainClock} from './data/option-chain.mjs';
import {pairedInterest} from './data/option-walls.mjs';
import {moveSession,sessionEstimate,benchmarks} from './data/daily-move.mjs';
import {screenZeroDay,reviewExpiry} from './data/zero-day.mjs';
import {formatPrice} from './data/market';

const noWatchlist=[];
export function ZeroDay({rules,roles,symbol,marketKey,flow,chain,now,instrument,levelDate,setupData,onInspect}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const session=moveSession(now),day=session?.target.day;
  const {nearest,eligible,sameDay,primary}=reviewExpiry(chain,symbol,marketKey,now);
  const active=!!(session?.regular&&eligible),today=chainClock(now,symbol).today;
  const quotes=useMarketQuotes(noWatchlist,false,[marketKey,'SPY','QQQ','ES','NQ',benchmarks[symbol]?.index],!!marketKey,false,{view:'overview'});
  const {range,issue}=sessionEstimate(quotes,symbol,session,marketKey,chain.stock);
  const oi=nearest&&!primary&&pairedInterest(chain,symbol,now);
  const heading=sameDay?'0DTE':eligible?daysToExpiry(today,nearest)+' DTE':'Options';
  const independent=useSetupData(marketKey,'2m',day,active&&!!instrument&&levelDate===day&&!setupData);
  const result=screenZeroDay({rules,symbol,marketKey,chain,now,quotes,instrument,roles,levelDate,data:setupData||independent});
  const {leg,label,reason}=result;
  const prints=flow?.status==='ready'&&flow.day===day&&flow.at>=now-120000&&flow.rows.filter(r=>r.key===marketKey&&r.expiry===nearest);
  const balance=prints&&prints.reduce((total,r)=>total+(r.right==='C'?1:-1)*r.premium,0);
  return <><PairMove quotes={quotes} now={now}/><section className="oc-day" aria-label={symbol+' '+heading+' paper screen'}>
    <div className="oc-line">
      <div className="oc-actions"><strong>{heading} · Paper review{eligible&&' · '+nearest}</strong>
        <strong className={leg?(leg.right==='C'?'green':'red'):'amber'}>{leg?symbol+' $'+formatPrice(leg.strike)+' '+label:label}</strong>
        <small>{reason}</small>
      </div>
      {leg&&<button type="button" className="button secondary" onClick={()=>onInspect(leg)}>Inspect contract</button>}
    </div>
    {nearest&&!primary&&<small>{nearest!==today?'No remaining same-day expiry · ':''}Nearest listed {nearest} · {range?'One session $'+formatPrice(range.low)+'–$'+formatPrice(range.high)+' · IBKR 30d IV '+formatPrice(chain.stock.iv30*100)+'%'+(chain.stock.mode===2?' frozen':''):issue}
      {oi?.walls.map(w=><span key={w.side}> · {w.side} wall ${formatPrice(w.strike)}{oi.frozen?' frozen':''}</span>)}</small>}
    {leg&&prints?.length>0&&<small>Unusual Whales · {nearest} · {balance===0?'Even premium':(balance>0?'Call':'Put')+' premium leads · '+((balance>0)===(leg.right==='C')?'same side as':'opposite side to')+' paper idea'} · context only</small>}
    {leg&&<>
      <div className="oc-day-prices">
        <span>Expires <strong>{leg.expiry}</strong></span>
        <span>Bid / ask <strong>${formatPrice(leg.bid)} / ${formatPrice(leg.ask)}</strong></span>
        <span>One contract at ask <strong>${formatPrice(result.premium)}</strong></span>
        <span>Expiration breakeven <strong>${formatPrice(result.breakeven)}</strong></span>
        <span>Delta <strong>{leg.model.delta.toFixed(2)}</strong></span>
        <span>Spread <strong>{result.width.percent.toFixed(1)}%</strong></span>
      </div>
      <small>Full premium at risk · before fees · IBKR · oldest quote, size or model input {journalStamp(result.asOf)} {zoneLabel} · {result.interest.count} paired strikes · Session {result.limit.name} ${formatPrice(result.limit.value)}
        {result.delayedContext?' · Some market context may be delayed.':''}</small>
    </>}
    <details><summary>Screening rules and risk</summary>
      <p>SPY and QQQ use today’s New York expiry. Other listings use the nearest verified expiry. A 2m saved-zone retest uses the active scan rules. The separate directional check still requires agreement with the underlying, ES, NQ, EMA and VWAP. Screening stops 30 minutes before the regular close, including early closes.</p>
      <p>Checks the nearest strike and the adjacent strike on the in-the-money side. Requires live two-sided size, quotes and model data within 15 seconds, absolute delta 0.40–0.65 and spread up to 5% of midpoint. Prefers delta closest to 0.50, then a narrower spread.</p>
      <p>Needs five paired strikes. For same-day contracts, breakeven must fall before the nearest opposing zone, applicable open interest wall or expected range edge. For later expirations, those levels describe the session only. Expiration breakeven is shown separately. Those levels are estimates. The full premium can be lost. Calculations exclude fees and slippage. Broker cutoffs may be earlier.</p>
    </details>
  </section></>;
}
