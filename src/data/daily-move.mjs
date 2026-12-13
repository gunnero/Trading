import {validDay,marketDay,addDays} from './calendar.mjs';

import {marketSession,tradingDay} from './market-session.mjs';
import {evaluateRetest,stageLabel} from './retests.mjs';
import {chainClock} from './option-chain.mjs';
import {locate} from './market.js';

export const benchmarks = {
  SPY: {index:'VIX', underlying:'S&P 500', url:'https://www.cboe.com/tradable-products/volatility-trading/'},
  QQQ: {index:'VXN', underlying:'Nasdaq-100', url:'https://www.cboe.com/data/quotes/VXN/dashboard'}
};

const positive = value => Number.isFinite(value) && value > 0;

function quoteIssue(result, symbol) {
  if (!result || result.status === 'loading') return `Loading ${symbol}…`;
  if (result.status === 'stale') return `${symbol} is cached or old. Waiting for a fresh quote.`;
  const q = result.quote;
  if (result.status !== 'ok' || !positive(q?.price) || !validDay(q.sessionDate) ||
      (q.providerSymbol !== symbol && !(['VIX','VXN'].includes(symbol) && q.providerSymbol === '^' + symbol)) ||
      !Number.isFinite(Date.parse(q.observedAt)) || marketDay(q.observedAt) !== q.sessionDate) {
    return `${symbol} quote unavailable.`;
  }
}

// Keep the unrounded daily fraction for comparisons, even when the
// displayed percentage rounds. Each ETF has its own volatility index.
export function dailyMove(quotes, symbol = 'SPY') {
  const {index} = benchmarks[symbol];
  const issue = quoteIssue(quotes[index], index);
  if (issue) return {issue};
  const volatility = quotes[index].quote;
  const estimate = {percent: volatility.price / 16, date: volatility.sessionDate};
  const fundIssue = quoteIssue(quotes[symbol], symbol);
  if (fundIssue) return {...estimate, issue: fundIssue};
  const fund = quotes[symbol].quote;
  if (volatility.sessionDate !== fund.sessionDate) {
    return {...estimate, issue: `Waiting for ${index} and ${symbol} quotes from the same session.`};
  }
  // Extended trades can use today's close for the change, or omit the
  // reference entirely. Never substitute that baseline for the prior close.
  if (fund.sessionType !== 'regular' || volatility.sessionType !== 'regular') {
    return {...estimate, issue: `${symbol} comparison is available with regular-session quotes.`};
  }
  const base = fund.previousClose;
  if (!positive(base)) return {...estimate, issue: `${symbol} previous close unavailable.`};
  return project(estimate,base,fund.price);
}

function project(estimate,base,price) {
  const amount = base * estimate.percent / 100;
  const low = base - amount, high = base + amount;
  if (price == null) return {...estimate,range:{base,amount,low,high}};
  const position = price < low ? 'Below range' : price > high ? 'Above range' : 'Inside range';
  return {...estimate, range: {
    base, amount, low, high, position, excess: Math.max(0, low - price, price - high),
    change: (price - base) / base * 100,
    ratio: (price - base) / amount
  }};
}

// The target advances at the regular close, including on shortened sessions.
// Only an observed closing print may anchor the next session.
export function moveSession(now) {
  const clock = marketSession(now);
  if (clock.state === 'unknown') return null;
  const regular = clock.state === 'open', pre = clock.state === 'pre';
  const target = regular ? clock.today : clock.nextOpen && tradingDay(marketDay(clock.nextOpen));
  if (!target) return null;
  for (let i=1; i<=10; i++) {
    const prior = tradingDay(addDays(target.day,-i));
    if (prior.kind === 'session') return {target,prior,regular,pre,now};
    if (prior.kind === 'unknown') break;
  }
  return null;
}

function recent(q,session,minutes) {
  const at = Date.parse(q?.observedAt);
  return q?.sessionDate === session.target.day && at <= session.now+1000 &&
    at >= session.now - (q.live ? 30000 : minutes*60000);
}
function closing(q, session) {
  const at = Date.parse(q?.observedAt);
  return q?.sessionDate === session.prior.day && positive(q.price) &&
    at >= Date.parse(session.prior.close) && at <= Date.parse(session.prior.optionsClose)+60000 &&
    at <= session.now+1000;
}

export function sessionEstimate(quotes,symbol,session) {
  if (!session) return {issue:'Schedule unavailable.'};
  const {index} = benchmarks[symbol], volatility = quotes[index]?.quote, fund = quotes[symbol]?.quote;
  const issue = quoteIssue(quotes[index],index);
  if (issue) return {issue};
  if (session.regular) {
    if (!recent(volatility,session,30) || volatility.sessionType !== 'regular')
      return {issue:`Waiting for this session’s ${index}.`};
    if (!recent(fund,session,3) || Date.parse(fund.observedAt)<Date.parse(session.target.open))
      return {percent:volatility.price/16,issue:`Waiting for a current ${symbol} quote.`};
    return dailyMove(quotes,symbol);
  }
  const preIndex = session.pre && volatility.sessionType === 'pre' && recent(volatility,session,30);
  if (!preIndex && (volatility.sessionType !== 'regular' || !closing(volatility,session)))
    return {issue:`Waiting for the ${index} close.`};
  const estimate = {percent:volatility.price/16,date:volatility.sessionDate};
  const fundIssue = quoteIssue(quotes[symbol],symbol);
  if (fundIssue) return {...estimate,issue:fundIssue};
  const reference = fund.sessionType === 'regular' ? fund : fund.regularReference;
  if (!closing(reference,session)) return {...estimate,issue:`Waiting for the ${symbol} regular close.`};
  const price = session.pre && fund.sessionType === 'pre' && recent(fund,session,10) ? fund.price : null;
  return project(estimate,reference.price,price);
}

function futureSign(result,key,session) {
  const q=result?.quote;
  if (result?.status!=='ok' || q?.kind!=='future' || !recent(q,session,20) ||
      !positive(q.price) || !positive(q.previousClose) ||
      !(q.providerSymbol===key+'=F' || new RegExp('^'+key+'[HMUZ][0-9]{1,4}$').test(q.providerSymbol))) return null;
  return Math.sign(q.price-q.previousClose);
}

// Recheck the source window on every update, even if a poll is still pending.
function closedSetup(data,symbol,session) {
  const open=Date.parse(session.target.open)/1000;
  const count=Math.floor((session.now/1000-open)/120), through=open+120*count;
  if (!count) return {issue:'Waiting for first close'};
  if (!data || data.status==='loading') return {issue:'Checking candles'};
  if (data.status!=='ok') return {issue:stageLabel(['insufficient','stale'].includes(data.status)?data.status:'unavailable')};
  if (data.from!==session.target.day || data.symbol!==symbol || data.timeframe!=='2m' ||
      data.quote?.providerSymbol!==symbol || data.quote.sessionType!=='regular' ||
      data.quote.sessionDate!==session.target.day || !positive(data.quote.price) ||
      !(Date.parse(data.quote.observedAt)>=through*1000 && Date.parse(data.quote.observedAt)<=session.now+1000) ||
      !(Date.parse(data.fetchedAt)<=session.now+1000) ||
      !(Date.parse(data.fetchedAt)>=through*1000) || data.through!==through ||
      data.coverage?.expected!==count || data.coverage.received!==count)
    return {issue:'Waiting for latest close'};
  const bars=data.bars?.filter(b=>b.sessionDate===session.target.day);
  if (bars?.length!==count || !bars.every((b,i)=>b.closed && b.timestamp===open+i*120 &&
      b.end===b.timestamp+120 && [b.open,b.high,b.low,b.close].every(positive)))
    return {issue:'Incomplete history'};
  return {latest:bars.at(-1)};
}

export function assessSession({symbol,session,quotes,data,instrument,levelDate,roles}) {
  const waiting={bias:'Pending',entry:'Market closed',reason:'Waiting for the next U.S. pre-market.'};
  if (!session) return {...waiting,entry:'Schedule unknown',reason:'No verified U.S. session schedule.'};
  if (!session.regular && !session.pre) return waiting;
  const fund=quotes[symbol]?.quote, day=session.target.day;
  const usable=!quoteIssue(quotes[symbol],symbol) && recent(fund,session,session.pre?10:3) &&
    fund.sessionType===(session.pre?'pre':'regular') &&
    Date.parse(fund.observedAt)>=Date.parse(session.pre?session.target.pre:session.target.open);
  const checked = session.regular ? closedSetup(data,symbol,session) : {};
  const currentLevels=instrument?.symbol===symbol && !instrument.futures && levelDate===day && instrument.zones.some(z=>z.type!=='G');
  const location=currentLevels && usable && (session.pre || roles?.status==='ok') ?
    locate(fund.price,session.pre?instrument:roles.instrument) : null;
  const result={...waiting,location,latest:checked.latest};
  if (session.pre) result.entry='Awaiting open';
  else if (!currentLevels) result.entry=instrument && levelDate!==day?'Dated levels':'No levels';
  else if (!usable) result.entry='Waiting for price';
  else if (checked.issue) result.entry=checked.issue;
  else if (Date.parse(fund.observedAt)<checked.latest.end*1000) result.entry='Waiting for price';
  else {
    // Never replace the source's newer trade with an older overview tick.
    const quote=Date.parse(fund.observedAt)>Date.parse(data.quote.observedAt)?fund:data.quote;
    const setup=evaluateRetest(instrument,levelDate,{...data,quote},session.now);
    result.setup=setup;
    result.entry=setup.stage==='confirmed'? `${setup.direction==='bullish'?'Bullish':'Bearish'} retest confirmed` : stageLabel(setup.stage);
  }
  const base=session.pre ? (closing(fund?.regularReference,session)?fund.regularReference.price:null) : fund?.previousClose;
  if (!usable || !positive(base)) return {...result,reason:`Waiting for ${symbol} and its prior close.`};
  const es=futureSign(quotes.ES,'ES',session),nq=futureSign(quotes.NQ,'NQ',session);
  if (es===null || nq===null) return {...result,reason:'Waiting for current ES and NQ changes.'};
  if (checked.issue) return {...result,reason:checked.issue};
  const sign=Math.sign(fund.price-base);
  if (!sign || sign!==es || sign!==nq) return {...result,bias:'Mixed',reason:`${symbol}, ES and NQ do not agree.`};
  if (session.regular) {
    if (Date.parse(fund.observedAt)<checked.latest.end*1000) return {...result,reason:'Waiting for a price after the last 2m close.'};
    const {close,indicators}=checked.latest, {ema9,ema21,vwap}=indicators||{};
    if (![ema9,ema21,vwap].every(positive)) return {...result,reason:'Waiting for EMA and VWAP.'};
    if (![ema9-ema21,close-ema21,close-vwap,fund.price-ema21,fund.price-vwap].every(delta=>Math.sign(delta)===sign))
      return {...result,bias:'Mixed',reason:'Price, 2m EMAs and VWAP do not all agree with futures.'};
  }
  if (currentLevels && !location) return {...result,reason:'Waiting for current level roles.'};
  // A just-broken zone can still have its old role on the higher timeframe.
  // Only block on an opposing zone ahead of price or currently being tested.
  const opposing=sign>0?location?.supply:location?.demand;
  if (opposing && (sign>0?opposing.low-fund.price:fund.price-opposing.high)<fund.price*.001) return {...result,bias:'Mixed',reason:`Price is testing or approaching ${sign>0?'supply':'demand'}.`};
  return {...result,bias:sign>0?'Bullish':'Bearish',
    reason:session.pre ? 'Pre-market price and both futures agree. No entry before the open.' :
      'Price, both futures, the closed 2m EMAs and VWAP agree.'};
}

// Compare only strikes with both sides reported, within a single TWS window.
export function pairedInterest(data,symbol,now) {
  if (data.status!=='ready' || data.symbol!==symbol || !validDay(data.expiry) || data.expiry<chainClock(now).first ||
      !Array.isArray(data.contracts) || !Array.isArray(data.window) ||
      !(data.at<=now+1000 && data.at>=now-15000)) return null;
  const rows=data.contracts.filter(c=>c.symbol===symbol && c.expiry===data.expiry && !c.issue &&
    [1,2].includes(c.mode) && Number.isSafeInteger(c.oi) && c.oi>=0 && c.oiAt<=now+1000 && c.oiAt>=now-300000);
  const result={count:0,calls:0,puts:0,oldest:now,frozen:false};
  for (const strike of new Set(data.window)) {
    const call=rows.find(r=>r.right==='C' && r.strike===strike);
    const put=rows.find(r=>r.right==='P' && r.strike===strike);
    if (!call || !put) continue;
    result.count++;
    result.calls+=call.oi;
    result.puts+=put.oi;
    result.oldest=Math.min(result.oldest,call.oiAt,put.oiAt);
    result.frozen ||= call.mode===2 || put.mode===2;
  }
  return result.count ? result : null;
}
