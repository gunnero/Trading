import {addDays, validDay} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';
import {evaluateRetest} from './retests.mjs';

export const deskFrameLabels = {'15m':'15-minute','30m':'30-minute','1h':'1 hour','4h':'4 hours',D:'Daily',W:'Weekly'};
const sheetFrames = {...deskFrameLabels,'15m':'15min','30m':'30min','1h':'1h','4h':'4h'};
const positive = value => Number.isFinite(value) && value > 0;

export function reviewZone(input) {
  const low = Number(input.low), high = Number(input.high);
  return ['S','D','G'].includes(input.type) && positive(low) && positive(high) && low <= high
    ? {...input,low,high} : null;
}

export function reviewLevelSheet(day, symbol, frame, inputs) {
  const zones = inputs.map(reviewZone);
  if (!validDay(day) || !/^[A-Z0-9.]{1,15}$/.test(symbol) || !Object.hasOwn(sheetFrames,frame) || !zones.length || zones.includes(null)) return '';
  const price = value => value.toLocaleString('en-US',{useGrouping:false,maximumFractionDigits:16});
  const levels = zones.map(zone => `${zone.type} ${price(zone.high)}-${price(zone.low)}`);
  return `LVLS ${day}\n${symbol}|${sheetFrames[frame]}|${[...new Set(levels)].join('|')}\n`;
}

export function chartReviewSeries(snapshot) {
  const candles = snapshot.candles.map(bar => ({timestamp:Date.parse(bar.at)/1000,date:bar.sessionDate || bar.at.slice(0,10),
    ohlc:[bar.open,bar.close,bar.low,bar.high],volume:bar.volume,partial:bar.status!=='completed'}));
  const series = Object.fromEntries(['ema9','ema21','vwap'].map(name=>[name,snapshot.candles.map(bar=>bar.indicators?.[name]??null)]));
  return {candles,indicators:{series}};
}

export function priorReplaySession(day) {
  if (!validDay(day)) return null;
  for (let i=1;i<=10;i++) {
    const previous = addDays(day,-i);
    if (tradingDay(previous).kind==='session') return previous;
  }
  return null;
}

export function replayHistory(history, key, day) {
  const schedule = tradingDay(day);
  if (schedule.kind!=='session' || history.symbol!==key || history.timeframe!=='2m' ||
      !['ok','stale'].includes(history.status) || !Number.isFinite(history.observedThrough)) return null;
  const open = Date.parse(schedule.open)/1000, close = Date.parse(schedule.close)/1000;
  const expectedThrough = Math.min(close,history.observedThrough);
  const available = (history.candles || []).flatMap((bar,index) =>
    bar.complete===true && bar.end <= expectedThrough && bar.ohlc?.length===4 && bar.ohlc.every(positive)
      ? [{...bar,indicators:Object.fromEntries(['ema9','ema21','vwap'].map(name=>[name,history.indicators?.series?.[name]?.[index]??null]))}]
      : []);
  const prior = available.findLast(bar=>bar.sessionDate<day && bar.end<=open);
  const byStart = new Map(available.filter(bar=>bar.sessionDate===day).map(bar=>[bar.timestamp,bar]));
  const bars = [];
  for (let start=open; Math.min(start+120,close)<=expectedThrough && start<close; start+=120) {
    const bar=byStart.get(start);
    if (!bar || bar.end!==Math.min(start+120,close)) return {bars,prior,gapAt:start,unfinished:false};
    bars.push(bar);
  }
  return {bars,prior,gapAt:null,unfinished:expectedThrough<close};
}

export function replayRetest(zone, day, history, index) {
  const bars=history.bars.slice(0,index+1), latest=bars.at(-1);
  if (!latest) return null;
  const normalize = bar => {
    const [open,close,low,high]=bar.ohlc;
    return {...bar,open,close,low,high,closed:true};
  };
  return evaluateRetest({sourceDate:day,zones:[zone]},day,{
    status:'ok',timeframe:'2m',through:latest.end,quote:{price:latest.ohlc[1],sessionDate:day,sessionType:'regular'},
    bars:[...(history.prior?[history.prior]:[]),...bars].map(normalize),
  },latest.end*1000);
}
