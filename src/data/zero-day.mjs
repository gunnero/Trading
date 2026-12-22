import {isEquityKey} from './instruments.mjs';
import {validDay} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';
import {assessSession,moveSession,sessionEstimate} from './daily-move.mjs';
import {chainClock,closest,fillable,positive,spread} from './option-chain.mjs';
import {MAX_OI_AGE,MIN_PAIRS,pairedInterest} from './option-walls.mjs';

const fresh=(at,now)=>Number.isFinite(at)&&at>=now-15000&&at<=now+1000;
const wait=reason=>({label:'Wait',reason});

// Paper screening only. The directional evidence comes from the underlying, not
// the option premium or the side with the most outstanding contracts.
export function zeroDayDirection(session,assessment){
  if(!session?.regular)return wait('Regular session closed. Check again after the open.');
  if(Date.parse(session.target.close)-session.now<=30*60000)return wait('Screening ends 30 minutes before the regular close.');
  if(!['Bullish','Bearish'].includes(assessment.bias))return wait(assessment.reason);
  if(assessment.setup?.stage!=='confirmed')return wait('2m saved levels · '+assessment.entry);
  if(assessment.setup.direction!==assessment.bias.toLowerCase())return wait('The retest and session bias disagree.');
  return {label:assessment.bias==='Bullish'?'Call':'Put',right:assessment.bias==='Bullish'?'C':'P'};
}

export function reviewExpiry(chain,symbol,marketKey,now){
  if(chain?.status!=='ready'||chain.symbol!==symbol||(chain.listing||symbol)!==marketKey||
     !isEquityKey(marketKey)||marketKey.split(':').at(-1)!==symbol)return {};
  const {first,today}=chainClock(now,symbol);
  const nearest=chain.dates?.filter(d=>validDay(d)&&d>=first&&tradingDay(d).kind==='session').sort()[0];
  const primary=['SPY','QQQ'].includes(symbol);
  const eligible=!!nearest&&nearest===chain.expiry&&(!primary||nearest===today);
  return {nearest,eligible,sameDay:eligible&&nearest===today,primary};
}

export function screenZeroDay({rules,symbol,marketKey=symbol,chain,quotes,data,instrument,levelDate,roles,now}){
  const session=moveSession(now),clock=chainClock(now,symbol);
  if(!session?.regular)return wait('Regular session closed. Check again after the open.');
  const day=session.target.day;
  const {nearest,eligible,sameDay,primary}=reviewExpiry(chain,symbol,marketKey,now);
  if(!nearest)return wait('Waiting for a verified IBKR chain.');
  if(!eligible)return wait(primary?'Select a listed expiration for today, '+day+' (New York).':'Select the nearest listed expiration, '+nearest+'.');
  if(!clock.open||!fresh(chain.at,now)||!fresh(chain.serverTime,now))return wait('Waiting for a current IBKR snapshot.');
  const stock=chain.stock,quote=quotes[marketKey]?.quote;
  if(stock?.mode!==1||stock.issue||!positive(stock.last)||!fresh(stock.tradeTime,now)||
     quotes[marketKey]?.status!=='ok'||!quote?.live||quote.providerSymbol!==symbol||quote.sessionDate!==day||
     quote.sessionType!=='regular'||!positive(quote.price)||!fresh(Date.parse(quote.observedAt),now)||
     Math.abs(quote.price-stock.last)>stock.last*.001)
    return wait('Waiting for matching live '+symbol+' prices.');
  // Recheck the setup against the newer trade if the chain leads Overview.
  if(stock.tradeTime>Date.parse(quote.observedAt)){
    quotes={...quotes,[marketKey]:{...quotes[marketKey],quote:{...quote,price:stock.last,observedAt:new Date(stock.tradeTime).toISOString()}}};
  }
  const spot=quotes[marketKey].quote.price;
  const assessment=assessSession({rules,symbol,marketKey,session,quotes,data,instrument,levelDate,roles});
  const direction=zeroDayDirection(session,assessment);
  if(!direction.right)return direction;
  const {right}=direction,call=right==='C',sign=call?1:-1;
  const {range,issue}=sessionEstimate(quotes,symbol,session,marketKey,stock);
  if(!range||spot<range.low||spot>range.high)return wait(issue||'Price is outside the estimated daily range.');
  const interest=pairedInterest(chain,symbol,now);
  if(!interest||interest.frozen||interest.count<MIN_PAIRS)
    return wait('Need five recent paired strikes. Refresh the chain if open interest has expired.');
  const strikes=[...new Set(chain.window)].sort((a,b)=>a-b);
  if(spot<strikes[0]||spot>strikes.at(-1))return wait('Center the chain on the underlying price using ATM.');
  const atm=closest(strikes,spot),inside=strikes[strikes.indexOf(atm)-sign];
  const limits=[{name:'estimated range',value:call?range.high:range.low}];
  const zone=call?assessment.location?.supply:assessment.location?.demand;
  if(zone)limits.push({name:call?'supply':'demand',value:call?zone.low:zone.high});
  for(const wall of interest.walls){
    if(wall.side===(call?'call':'put')&&(wall.strike-spot)*sign>=0)
      limits.push({name:wall.side+' wall',value:wall.strike});
  }
  const limit=limits.sort((a,b)=>sign*(a.value-b.value))[0];
  const candidates=[];
  for(const leg of chain.contracts){
    if(leg.symbol!==symbol||leg.listing!==chain.listing||leg.expiry!==nearest||leg.right!==right||!leg.key||
      (leg.strike!==atm&&leg.strike!==inside)||!positive(leg.strike)||
      !fillable(leg,'ask',1,clock,now)||!fillable(leg,'bid',1,clock,now)||
      !fresh(leg.model?.at,now)||!Number.isFinite(leg.model?.delta))continue;
    const delta=leg.model.delta*sign,width=spread(leg);
    if(!Number.isSafeInteger(leg.oi)||leg.oi<0||!Number.isFinite(leg.oiAt)||
      leg.oiAt<now-MAX_OI_AGE||leg.oiAt>now+1000)continue;
    if(delta<.40||delta>.65||width.percent>5)continue;
    const breakeven=leg.strike+sign*leg.ask;
    if((breakeven-spot)*sign<=0)continue;
    candidates.push({leg,breakeven,width,delta,premium:leg.ask*100,
      asOf:Math.min(leg.bidAt,leg.askAt,leg.askSizeAt,leg.bidSizeAt,leg.model.at)});
  }
  if(!candidates.length)return wait('No near-money contract passes quote, size, open interest, delta and spread checks.');
  const best=candidates.filter(c=>!sameDay||(limit.value-c.breakeven)*sign>0)
    .sort((a,b)=>Math.abs(a.delta-.5)-Math.abs(b.delta-.5)||a.width.percent-b.width.percent||a.premium-b.premium)[0];
  if(!best)return wait('Expiration breakeven reaches or passes the '+limit.name+' at $'+limit.value.toFixed(2)+'.');
  return {...best,...direction,limit,interest,reason:assessment.bias+' bias and confirmed 2m retest',
    retestAt:assessment.setup.confirmedAt,delayedContext:!quotes.ES.quote.live||!quotes.NQ.quote.live||
      (primary&&!quotes[symbol==='SPY'?'VIX':'VXN'].quote.live)||data.provider!=='IBKR'};
}
