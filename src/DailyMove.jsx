import {ArrowsOutLineHorizontal, CaretDown} from '@phosphor-icons/react';
import {zeroDayDirection} from './data/zero-day.mjs';
import {useDisplayTime} from './DisplayTime';
import {assessSession, benchmarks, moveSession, sessionEstimate, stockIV} from './data/daily-move.mjs';
import {formatPrice, zoneText, matchingInstrument} from './data/market.js';
import {quoteChange, quoteDelay, quoteSourceLabel} from './data/quotes.mjs';
import {useState} from 'react';
import {useSetupData} from './useStockSetup';
import {WallSummary,WallDetails} from './OptionWalls';
import {useOrderFlow} from './IbkrOrderFlow';
import './daily-move.css';

const sessionDate=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric',year:'numeric'});

function Range({range}) {
  const {low, high, base, ratio} = range;
  const offset = Math.min(1, Math.max(-1, ratio)) * 50;
  return <span className="move-scale">
    <span className="move-track" aria-hidden="true">
      {Number.isFinite(offset) && <><span className="move-fill" style={{left: `${50 + Math.min(0, offset)}%`, width: `${Math.abs(offset)}%`}}/>
      <span className="move-marker" style={{left: `${50 + offset}%`}}/></>}
    </span>
    <span className="move-labels">
      <span><span className="sr-only">Lower estimate </span>${formatPrice(low)}</span>
      <span>Prev. close ${formatPrice(base)}</span>
      <span><span className="sr-only">Upper estimate </span>${formatPrice(high)}</span>
    </span>
  </span>;
}

function QuoteSource({symbol, result}) {
  const {quoteStamp} = useDisplayTime();
  const q = result?.quote;
  if (!q || !Number.isFinite(Date.parse(q.observedAt))) return <div>{symbol} · Unavailable</div>;
  return <div><strong>{symbol}</strong> · {result.status === 'stale' && 'Cached / old · '}
    {Number.isFinite(q.price)?formatPrice(q.price):'—'} ({q.kind==='index'||Number.isFinite(q.changePercent)?quoteChange(q):'—'}) · {quoteSourceLabel(result)} · {quoteDelay(q)} · {quoteStamp(q)}</div>;
}

function Tape({symbol}) {
  const feed=useOrderFlow(symbol), now=Date.now();
  const {clockTime,zoneLabel}=useDisplayTime();
  const fresh=at=>at>=now-15000 && at<=now+1000;
  const best=feed?.quote?.status==='live' && fresh(feed.quote.reading?.at) && feed.quote.reading;
  const prints=feed?.tape?.status==='live'?feed.tape.trades.filter(t=>fresh(t.at)):[];
  return <p><strong>IBKR order flow</strong> · {best?
    `Bid $${formatPrice(best.bid)} / ask $${formatPrice(best.ask)} · ${clockTime(best.at,true)} ${zoneLabel}`:'No fresh bid/ask'}
    {' · '}{prints.length?`${prints.length} recent prints · ${prints.reduce((sum,t)=>sum+t.size,0).toLocaleString()} shares · last $${formatPrice(prints[0].price)} at ${clockTime(prints[0].at,true)} ${zoneLabel}`:'No fresh trades'}</p>;
}

function Evidence({rules,walls,range,marketKey,symbol,session,quotes,assessment,data,levelDate,instrument,roles}) {
  const {index,underlying,url}=benchmarks[symbol]||{index:'30d IV',underlying:symbol};
  const iv=!url&&stockIV(walls.stock,session);
  const {clockStamp,zoneLabel}=useDisplayTime();
  const {reason,latest,location,setup}=assessment;
  const watch=zeroDayDirection(session,assessment);
  const reference=quotes[marketKey]?.quote?.regularReference;
  const current=instrument && levelDate===session?.target.day && instrument.zones.some(z=>z.type!=='G');
  const sources=[marketKey,...(url?[index]:[]),'ES','NQ',...(index==='VIX'?['VIX1D']:['VIX','VIX1D'])];
  return <div className="move-details">
    <div>
      <strong>Directional bias</strong>
      <p>{reason}</p>
      <p>Pre-market bias requires {symbol}, ES and NQ to move the same way from their prior closes. During regular hours the last closed 2m candle and current price must also agree with EMA 9/21 and session VWAP. Nearby opposing zones make the reading mixed.</p>
      <p><strong>2m retest</strong> · {assessment.entry}{setup?.zone && ` · ${zoneText(setup.zone)}`}{setup?.confirmedAt && ` · retest at ${clockStamp(setup.confirmedAt*1000)} ${zoneLabel}`}</p>
      {latest && <p>{data.provider||data.quote.provider}{data.liveFallback?' fallback':''} · {clockStamp(latest.end*1000)} {zoneLabel} · close {formatPrice(latest.close)}
        {['ema9','ema21','vwap'].map((k,i)=><span key={k}> · {['EMA 9','EMA 21','VWAP'][i]} {Number.isFinite(latest.indicators?.[k])?formatPrice(latest.indicators[k]):'—'}</span>)}</p>}
      <p>{!current ? `No matching levels for this session.${instrument?' Last sheet '+levelDate+'.':''}` :
        location ? `${levelDate} · ${location.label} · supply ${zoneText(location.supply)} · demand ${zoneText(location.demand)}` : `Levels dated ${levelDate}. Waiting for price and current roles.`}</p>
      <p><strong>{walls.slots.today?'0DTE':'Options'} · {watch.right?watch.label+' watch':'Wait'}</strong> · <a href={'#options/'+marketKey}>Check {symbol} contracts</a></p>
      <p>Confirmation requires a break and a separate closed retest at a saved zone. Bias alone cannot confirm an entry.</p>
    </div>
    <div>
      <strong>Range and sources</strong>
      <p>{index} ÷ 16 approximates one trading day of volatility from 30-day {underlying} options. The range uses {symbol}’s prior regular close and updates with {index}. Price can move beyond either end.</p>
      {reference && <p>Regular reference · {reference.provider} · {reference.sessionDate} · ${formatPrice(reference.price)}</p>}
      {sources.map(key=><QuoteSource key={key} symbol={key} result={quotes[key]}/>)}
      {url?<a href={url} target="_blank" rel="noopener noreferrer">Cboe {index} overview ↗</a>:
        <p>IBKR 30-day implied volatility · {iv?formatPrice(iv.price)+'% · '+(iv.live?'Live':'Frozen')+' · received '+clockStamp(iv.received)+' '+zoneLabel:'Unavailable'}</p>}
    </div>
    <WallDetails view={walls} context={{rules,symbol,marketKey,session,quotes,data,range,levelDate,instrument,roles}}/>
    <div className="move-context">
      <strong>Additional context</strong>
      <p>Volatility changes, open interest and trade prints provide context only. None identifies which side initiated a trade.</p>
      <a href={'#options/'+marketKey}>Review unusual options activity</a>
      {session?.regular || session?.pre ? <Tape symbol={marketKey}/> : <p>Order flow resumes in pre-market.</p>}
    </div>
  </div>;
}

export function DailyMove({walls,quotes,sheet,roles,scan,interval,extra,stockRoles}) {
  const session=moveSession(Date.now());
  const rules=scan.profile.versions&&!scan.profile.error?scan.profile.rules:null;
  return <>{Object.keys(benchmarks).map(symbol=><MoveRow rules={rules} key={symbol} walls={walls[symbol]} {...{symbol,quotes,sheet,session,interval}}
    roles={roles[symbol]} scanData={scan.primaryData?.[symbol]}/>)}
    {extra&&<MoveRow rules={rules} key={extra.id} extra={extra} symbol={extra.symbol} roles={stockRoles} walls={walls[extra.id]} {...{quotes,sheet,session,interval}}/>}</>;
}

function MoveRow({rules,extra,walls,quotes,symbol,session,sheet,roles,scanData,interval}) {
  const [expanded,setExpanded]=useState(false);
  const marketKey=extra?.id||symbol;
  const {index}=benchmarks[symbol]||{index:'30d IV'};
  const instrument=extra?matchingInstrument(extra,sheet):sheet.instruments[symbol]?.futures?null:sheet.instruments[symbol];
  const levelDate=instrument?.sourceDate||sheet.date, day=session?.target.day;
  const shared=!extra && interval==='2m' && instrument && levelDate===day;
  const independent=useSetupData(marketKey,'2m',day,session?.regular && !shared);
  const data=shared?scanData:independent;
  const assessment=assessSession({rules,symbol,marketKey,session,quotes,data,instrument,levelDate,roles});
  const {bias,entry}=assessment;
  const {percent,range,issue}=sessionEstimate(quotes,symbol,session,marketKey,walls.stock);
  const volatility=extra?stockIV(walls.stock,session):quotes[index]?.quote, fund=quotes[marketKey]?.quote;
  const phase=session?.pre?'Pre-market':session?.regular?'Regular session':'Next session';
  const delay=volatility?.live?'live':extra?'frozen':volatility?.delayMinutes?`${volatility.delayMinutes}m delay`:'delayed';
  return <details className="daily-move" name="session-outlook" onToggle={e=>setExpanded(e.currentTarget.open)}>
    <summary>
      <span className="move-heading">
        <strong><ArrowsOutLineHorizontal size={19} aria-hidden="true"/>{symbol} · {phase}</strong>
        <span>{day?sessionDate.format(Date.parse(day)):'Unknown schedule'}</span>
      </span>
      <span className="move-estimate">
        {percent!=null ? <><strong>±{percent.toFixed(2)}%{range && <span> ±${formatPrice(range.amount)}</span>}</strong>
          <span>{index} {formatPrice(volatility.price)} · {delay}</span></> : <span>Estimate pending</span>}
      </span>
      {range ? <Range range={range}/> : <span className="move-issue">{issue}</span>}
      <span className="move-reading">
        {range?.position ? <><strong>${formatPrice(fund.price)} <span className={range.change<0?'red':range.change>0?'green':''}>{range.change>0?'+':''}{range.change.toFixed(2)}%</span></strong>
          <span className={range.excess>0?'amber':''}>{range.position}{range.excess>0 && ` by $${formatPrice(range.excess)}`}</span></> :
          <>{range?<><strong>Preliminary</strong><span>From prior close</span></>:<span>Range pending</span>}</>}
      </span>
      <span className="move-signal"><span>Bias</span><strong className={bias==='Bullish'?'green':bias==='Bearish'?'red':bias==='Mixed'?'amber':''}>{bias}</strong></span>
      <span className="move-signal"><span>2m confirmation</span><strong>{entry}</strong></span>
      <CaretDown className="move-caret" size={16} aria-hidden="true"/>
      <WallSummary view={walls}/>
    </summary>
    {expanded && <Evidence {...{rules,walls,range,roles,symbol,marketKey,session,quotes,assessment,data,levelDate,instrument}}/>}
  </details>;
}
