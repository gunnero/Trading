import {validDay} from '../src/data/calendar.mjs';
import {readChartSettings} from '../src/data/chart-settings.mjs';
import {currentMarketChart, FRAMES, supportsChart} from './market-data.mjs';

export const chartQuestion = /\b(charts?|candles?|candlesticks?|bars?|ema[ -]?(?:9|21)?|vwap|sma[ -]?\d*|trend|price action|momentum)\b/i;
const chartInterval = /\b(?:(2|5|15|30)[ -]?(?:m|min(?:ute)?s?)|(1|4)[ -]?(?:h|hrs?|hours?)|1d|1w|1mo|daily|weekly|monthly)\b/gi;
const frames = {daily: 'D', '1d': 'D', weekly: 'W', '1w': 'W', monthly: 'M', '1mo': 'M'};
const indicatorNames = {ema9: 'EMA 9', ema21: 'EMA 21', vwap: 'VWAP', pdh: 'Previous high', pdl: 'Previous low', pdc: 'Previous close',
  sma20: 'Daily SMA 20', sma50: 'Daily SMA 50', sma100: 'Daily SMA 100', sma200: 'Daily SMA 200'};
const finite = value => typeof value === 'number' && Number.isFinite(value);
const number = value => Number(value.toFixed(5));

export function requestedChartFrames(question) {
  if (/\b(?:all|every)\s+(?:(?:available|supported|chart)\s+)*(?:timeframes?|intervals?)\b/i.test(question)) return Object.keys(FRAMES);
  return [...new Set([...question.matchAll(chartInterval)].map(value=>value[1]?value[1]+'m':value[2]?value[2]+'h':frames[value[0].toLowerCase()]))];
}

export function defaultDeskChart(data, hint) {
  const p = data.preferences || {};
  const settings = readChartSettings({...data, preferences: p});
  const key = p.focus === 'custom' && p.customSymbol ? p.customSymbol : p.symbol || 'QQQ';
  return hint && supportsChart(hint.key,hint.frame) ? hint : {key, frame: settings.intervals[key] || settings.defaults.defaultTimeframe};
}

export function preferredDeskFrame(data, key) {
  if (key === 'US2Y') return 'D';
  const settings = readChartSettings({...data, preferences: data.preferences || {}});
  return settings.intervals[key] || settings.defaults.defaultTimeframe;
}

export async function deskChart({market, readPrimaryChart, symbol, key, frame, day, sessionState, time, window}) {
  const suffix=window?.before?'-'+String(Date.parse(window.before)):'';
  const source = {id: `chart-${symbol.toLowerCase()}-${frame.toLowerCase()}${suffix}`, title: `${symbol} · ${frame} chart${suffix?' history':''}`, route: 'overview',
    source: 'Market chart', status: 'unavailable', href: null, asOf: null, rows: [], limited: false};
  if (!supportsChart(key,frame)) return {source: {...source, message: key === 'US2Y' ? 'The U.S. 2-year Treasury chart uses daily observations.' : 'This listing or interval has no supported chart feed.'}};
  let chart;
  try { chart = await currentMarketChart(market,key,frame,{readPrimaryChart,withEvidence:true,window:window||{limit:24}}); } catch {}
  if (chart?.symbol !== key || chart.timeframe !== frame || !['ok','stale'].includes(chart.status)) {
    return {source: {...source, message: chart?.message || 'Chart data is temporarily unavailable.'}};
  }

  const quote = chart.quote || {}, provider = chart.provider || quote.provider;
  const isDailyYield = key === 'US2Y', live = !window?.before && provider === 'IBKR' && quote.live === true && chart.status === 'ok';
  const series = chart.indicators?.series || {}, candles = chart.candles || [], coverage = chart.coverage;
  const byIndex = index => Object.fromEntries(Object.keys(indicatorNames).flatMap(name => finite(series[name]?.[index]) ? [[name, number(series[name][index])]] : []));
  const snapshots = candles.flatMap((bar,index) => {
    if (!finite(bar.timestamp) || !bar.ohlc?.every(finite) || bar.ohlc.length !== 4) return [];
    const [open, close, low, high] = bar.ohlc;
    const completed = bar.complete === true && (!['W','M'].includes(frame) || !bar.partial);
    return [{at:new Date(bar.timestamp*1000).toISOString(), sessionDate:bar.lastDate || bar.sessionDate || bar.date,
      ...(completed && finite(bar.end) && {closedAt:new Date(bar.end*1000).toISOString()}), status:completed?'completed':'unconfirmed',
      open, high, low, close, ...(finite(bar.volume)&&{volume:bar.volume}), indicators:byIndex(index)}];
  });
  const observations = isDailyYield ? (chart.points || []).filter(p=>validDay(p.date)&&finite(p.price)).map(p=>({date:p.date,yieldPercent:p.price})) : [];
  if (!snapshots.length && !observations.length) return {source: {...source, message: chart.history?.oldestAvailable ? `No candles in this window. Earliest source candle ${time(chart.history.oldestAvailable)}.` : 'No valid chart readings were returned for this listing.'}};

  const last = snapshots.at(-1), completed = snapshots.findLast(bar=>bar.status==='completed');
  const sessionDate = last?.sessionDate || observations.at(-1)?.date || quote.sessionDate;
  const asObserved = window?.before ? last?.closedAt || last?.at || observations.at(-1)?.date
    : chart.observedThrough || (live ? chart.fetchedAt : quote.observedAt);
  const delivery = live ? 'Live IBKR snapshot' : provider === 'IBKR' ? 'IBKR chart history' : isDailyYield ? 'Daily Treasury observations'
    : chart.liveFallback ? 'Yahoo Finance fallback for the IBKR chart' : 'Yahoo Finance chart';
  const message = [delivery, (live||quote.kind==='equity') && 'Regular-session candles', asObserved && `Data through ${time(asObserved)}`, sessionDate && `Chart session ${sessionDate}`,
    chart.status==='stale' && 'Cached or old history', coverage?.hasGaps && 'Latest source session has missing candles',
    last && last.status!=='completed' && 'Latest candle unconfirmed or developing',
    live && 'Daily chart references from Yahoo Finance',
    chart.indicators?.dailyStatus==='stale' && 'Daily references are cached or old',
    chart.indicators?.dailyStatus==='unavailable' && 'Daily references unavailable',
    provider!=='IBKR'&&!isDailyYield && (quote.delayMinutes?`${quote.delayMinutes} min source delay`:'Delivery may be delayed'),
    !window?.before&&!live&&!isDailyYield && sessionState!=='open' && sessionDate!==day && 'Last available regular-session history',
    window?.before && `Candle window before ${time(window.before)}`,
  ].filter(Boolean).join(' · ');
  const indicators = Object.entries(completed?.indicators || {}).map(([name,value])=>`${indicatorNames[name]} ${value}`);
  const history = chart.completedHistory;
  const rows = isDailyYield ? observations.slice(-5).reverse().map(point=>({title:point.date,detail:`${point.yieldPercent}%`})) : [
    ...(history ? [{title:'Completed chart history',
      detail:`${history.completedCount} candles · ${time(history.first)} to ${time(history.last)} · High ${history.highestHigh.price} · Low ${history.lowestLow.price}`}] : []),
    {title:'Latest completed candle indicators', at:completed?.at, detail: indicators.length ? `${time(completed.closedAt || completed.at)} · ${indicators.join(' · ')}` : 'No completed indicator readings supplied.'},
    ...snapshots.slice(-5).reverse().map(bar=>({at:bar.at,title:`${time(bar.at)} · ${bar.status==='completed'?'Completed':'Unconfirmed / developing'}`,
      detail:`Open ${bar.open} · High ${bar.high} · Low ${bar.low} · Close ${bar.close}${bar.volume==null?'':` · Volume ${bar.volume}`}`})),
  ];
  return {source:{...source,source:provider || source.source,href:quote.sourceUrl || null,asOf:chart.fetchedAt || null,message,rows,limited:!!chart.history?.nextBefore,
    status:chart.status==='stale'||coverage?.hasGaps?'partial':'ok'},
  snapshot:{id:source.id,symbol:key,timeframe:frame,provider,delivery,live,chartStatus:chart.status,asObserved,sessionDate,coverage,history:chart.history,
    ...(history&&{completedHistory:history}),
    ...(asObserved && {displayObservationTime:time(asObserved)}),
    sourceDelayMinutes:quote.delayMinutes ?? null,currency:quote.currency || null,
    ...(!window?.before&&finite(quote.price)&&{chartReferenceQuote:{price:quote.price,at:quote.observedAt,session:quote.session}}),
    ...(isDailyYield?{observations}:{candles:snapshots,dailyIndicatorSource:'Yahoo Finance',dailyIndicatorStatus:chart.indicators?.dailyStatus,vwapStatus:chart.indicators?.vwapStatus})}};
}
