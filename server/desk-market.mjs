import {compareSetups, evaluateRetest, setupSource, stageLabel, topRetest} from '../src/data/retests.mjs';
import {LEVEL_FRAMES} from '../src/data/zone-roles.mjs';
import {matchingInstrument, zoneName} from '../src/data/market.js';
import {chartableEntry, stockEntry} from '../src/data/instruments.mjs';
import {LEVEL_LISTINGS} from '../src/data/level-listings.mjs';
import {FUTURES_CONTEXT} from '../src/data/market-context.mjs';
import {quoteKey} from '../src/data/quotes.mjs';
import {addDays} from '../src/data/calendar.mjs';
import {tradingDay} from '../src/data/market-session.mjs';

const futures = Object.fromEntries(FUTURES_CONTEXT.map(item => [item.label, item.key]));
export const marketContextSymbols = [...Object.keys(futures), 'VIX', 'VIX1D', 'DXY', 'US10Y', 'US2Y'];
export function deskListing(symbol, watchlist) {
  if (Object.hasOwn(futures,symbol)) return futures[symbol];
  if (['SPY','QQQ',...marketContextSymbols].includes(symbol)) return symbol;
  const entries = watchlist.filter(item => item.symbol === symbol && (chartableEntry(item) || ['FUTURES', 'CRYPTO'].includes(item.group)));
  if(entries.length===1)return quoteKey(entries[0]);
  return !entries.length && Object.hasOwn(LEVEL_LISTINGS,symbol) ? quoteKey(LEVEL_LISTINGS[symbol]) : null;
}

export async function deskSetups({market, watchlist, sheet, symbols, interval = '2m', day, at, time, ruleVersion}) {
  const primary = [{id: 'NASDAQ:QQQ', symbol: 'QQQ', group: 'FUND'}, {id: 'AMEX:SPY', symbol: 'SPY', group: 'FUND'}];
  const selected = symbols.length ? [...primary, ...watchlist.filter(chartableEntry)].filter(item => symbols.includes(item.symbol)) : watchlist.filter(stockEntry);
  const eligible = [...new Map(selected.map(item => [quoteKey(item), item])).values()].filter(entry => matchingInstrument(entry, sheet));
  const today = tradingDay(day);
  let lastRegularDay = day;
  if (today.kind !== 'session' || at < Date.parse(today.open)) {
    lastRegularDay = Array.from({length: 10}, (_, i) => addDays(day, -i - 1)).find(date => tradingDay(date).kind === 'session');
  }
  const allowedDates = new Set([day, lastRegularDay]);
  const candidates = eligible.filter(entry => {
    const instrument=matchingInstrument(entry,sheet);
    return allowedDates.has(instrument.sourceDate) && instrument.zones.some(zone=>zone.type!=='G');
  });
  const patterns=[], histories=new Map();
  const results = [], deadline = Date.now() + 25_000;
  let next = 0;
  async function worker() {
    while (next < candidates.length && Date.now() < deadline) {
      const entry = candidates[next++], instrument = matchingInstrument(entry, sheet), key = quoteKey(entry);
      const frame = interval === 'source' ? LEVEL_FRAMES[instrument.timeframe] : interval;
      let history;
      try { if (frame) history = await market.setupHistory(key, frame, instrument.sourceDate); } catch {}
      if (history?.symbol!==key || history.timeframe!==frame || history.from!==instrument.sourceDate) history=null;
      const result=evaluateRetest(instrument,instrument.sourceDate,history||{status:'unavailable',timeframe:frame},at,{
        rules:ruleVersion?.rules,
        onPattern:pattern=>patterns.push({...pattern,entry,ruleVersion}),
      });
      if(history?.status==='ok')histories.set(key,history);
      results.push({...result,entry});
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  const top = topRetest(results), ranked = results.toSorted(compareSetups);
  const usable=results.filter(item=>!['unavailable','stale','insufficient','indicators-unavailable','dated','awaiting-session','awaiting-candle','no-levels'].includes(item.stage)&&Number.isFinite(item.through));
  const partial=usable.length<candidates.length;
  const coverage={day,eligible:candidates.length,checked:results.length,usable:usable.length,
    unavailable:candidates.length-usable.length,excluded:eligible.length-candidates.length,
    through:usable.length?Math.min(...usable.map(row=>row.through)):null};
  const message = [`${results.length} of ${candidates.length} listings with levels for ${day}${lastRegularDay && lastRegularDay !== day ? ` or the last regular session (${lastRegularDay})` : ''} checked with ${interval === 'source' ? 'their level timeframes' : interval + ' confirmation'}.`,
    eligible.length > candidates.length ? `${eligible.length - candidates.length} had dated or gap-only levels.` : '',
    top ? `Highest-ranked match in the checked listings is ${top.entry.symbol} (${stageLabel(top.stage)}, ${top.sessionDate === day ? top.sessionDate : `last regular session ${top.sessionDate}`}).` : 'No listing passed the current Top / Hot criteria.',
    ruleVersion?`Scan rules v${ruleVersion.id} · ${ruleVersion.rules.confirm} confirmation closes · EMA ${ruleVersion.rules.ema?'on':'off'} · VWAP ${ruleVersion.rules.vwap?'on':'off'}.`:'Ranking uses closed candles, EMA and VWAP alignment, and price proximity.'].filter(Boolean).join(' ');
  return {status: partial ? 'partial' : 'ok', message, coverage,histories,patterns,confirmed:patterns.filter(item=>item.stage==='confirmed').sort(compareSetups), rows: ranked.slice(0, 10).map(item => ({
    title: `${item.entry.symbol} · ${stageLabel(item.stage)}`,
    ...(symbols.length===1 && ranked.length===1 && item.stage==='waiting-break' && {waiting:{
      stage:item.stage,marketKey:quoteKey(item.entry),timeframe:item.timeframe,sessionDate:item.sessionDate,
      rules:item.rules,version:ruleVersion?.id,
    }}),
    ...(symbols.length===1 && ranked.length===1 && item.breakAt && {setup:{
      listingId:item.entry.id, symbol:item.entry.symbol, stage:item.stage, timeframe:item.timeframe, sessionDate:item.sessionDate,
      direction:item.direction, edge:item.evidence.edge, close:item.breakClose, checks:item.checks,
      through:item.through, source:setupSource(item),distance:item.distance,barsSinceConfirmation:item.evidence.barsSinceConfirmation,
    }}),
    detail: [item.sessionDate && (item.sessionDate === day ? item.sessionDate : `Last regular session ${item.sessionDate}`), item.direction, item.zone && `${zoneName(item.zone.type)} ${item.zone.low}–${item.zone.high}`, item.timeframe, setupSource(item),
      item.breakAt && `Closed break ${item.breakClose} at ${time(item.breakAt * 1000)}`,
      item.confirmedAt && `Retest closed ${time(item.confirmedAt * 1000)}`, item.through && `Checked through ${time(item.through * 1000)}`,
      Number.isFinite(item.invalidation) && `Invalidation edge ${item.invalidation}`,
      ...(item.checks || []).map(check => `${check.name} ${check.passed === true ? 'aligned' : check.passed === false ? 'conflict' : 'unavailable'}`),
      item.quote?.observedAt && `Quote ${time(item.quote.observedAt)}`, item.message].filter(Boolean).join(' · '),
  })), limited: ranked.length > 10};
}

export const draftFrames = {'15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', D: 'Daily', W: 'Weekly'};
const anchorFields = {open: 0, close: 1, low: 2, high: 3};

export function chartEvidence(chart, key, frame, now) {
  if (chart?.symbol !== key || chart.timeframe !== frame || chart.status !== 'ok') return [];
  const cutoff = Math.min(now, Date.parse(chart.fetchedAt) - (chart.quote?.delayMinutes || 0) * 60000, Date.parse(chart.quote?.observedAt));
  return (chart.candles || []).filter(candle => candle.complete === true && (frame !== 'W' || candle.partial === false) && candle.end * 1000 <= cutoff &&
    candle.ohlc?.length === 4 && candle.ohlc.every(value => Number.isFinite(value) && value > 0)).slice(-30).map(candle => ({
    at: new Date(candle.timestamp * 1000).toISOString(), session: candle.sessionDate,
    ...Object.fromEntries(Object.entries(anchorFields).map(([name, index]) => [name, candle.ohlc[index]])),
  }));
}

export function buildLevelDraft(proposals, reference, day) {
  if (!Array.isArray(proposals) || !reference?.candles?.length) return null;
  const {candles, symbol, key, frame, provider} = reference;
  const zones = [];
  for (const item of proposals.slice(0, 8)) {
    if (!item || !['S', 'D', 'G'].includes(item.type) || typeof item.reason !== 'string') continue;
    const first = candles[item.first], second = candles[item.second];
    const a = Object.hasOwn(anchorFields, item.firstField) && first?.[item.firstField];
    const b = Object.hasOwn(anchorFields, item.secondField) && second?.[item.secondField];
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const low = Math.min(a, b), high = Math.max(a, b);
    if (zones.some(zone => zone.type === item.type && zone.low === low && zone.high === high)) continue;
    zones.push({type: item.type, low, high, reason: item.reason.slice(0, 400), first: first.at, second: second.at});
  }
  if (!zones.length) return null;
  const price = value => value.toLocaleString('en-US', {useGrouping: false, maximumFractionDigits: 16});
  return {symbol, key, frame, provider, day, zones, sheet: `LVLS ${day}\n${symbol}|${draftFrames[frame]}|${zones.map(zone => `${zone.type} ${price(zone.high)}-${price(zone.low)}`).join('|')}\n`};
}
