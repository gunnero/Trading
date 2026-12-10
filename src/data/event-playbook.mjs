import {marketDay, validDay} from './calendar.mjs';
import {locate} from './market.js';

function releaseLabel(title) {
  const name = title.trim().replace(/^(?:u\.?s\.?|united states)\s+/i, '');
  if (/^(?:core\s+)?(?:cpi\b|consumer price index\b)/i.test(name) && !/\b(?:preview|forecast|expectations)\b/i.test(name)) return 'CPI';
  if (/\b(?:fomc|fed(?:eral reserve)?)\b.*\bpress conference\b/i.test(name)) return 'FOMC press conference';
  if (/^(?:fomc (?:statement|(?:interest )?rate decision|decision|economic projections)\b|federal funds (?:target )?rate\b|fed(?:eral reserve)? (?:interest )?rate decision\b|interest rate decision$)/i.test(name)) return 'FOMC decision';
  return null;
}

export function macroReleases(events, from, to) {
  const releases = new Map();
  for (const row of events) {
    if (row.country !== 'US' || row.status === 'cancelled' || typeof row.title !== 'string') continue;
    const label = releaseLabel(row.title);
    const at = Date.parse(row.date);
    const timed = Number.isFinite(at);
    const day = validDay(row.calendarDate) ? row.calendarDate : timed ? marketDay(at) : null;
    if (!label || !day || day < from || day > to) continue;
    const id = `${label}:${timed ? at : day}`;
    const release = releases.get(id) || {id, label, day, at: timed ? at : null, estimated: true, rows: []};
    release.estimated &&= row.status === 'estimated' || !!row.dataStale;
    release.rows.push(row);
    releases.set(id, release);
  }
  const items = [...releases.values()];
  return items.filter(item => {
    if (item.at !== null) return true;
    const matches = items.filter(other => other.at !== null && other.day === item.day && other.label === item.label);
    if (matches.length !== 1) return true;
    // Date-only rows provide values when the calendar identifies one timed slot.
    matches[0].rows.push(...item.rows);
    return false;
  })
    .sort((a,b) => a.day.localeCompare(b.day) || (a.at ?? Infinity) - (b.at ?? Infinity));
}

export function defaultRelease(releases, day, now) {
  const today = releases.filter(item => item.day === day);
  return today.find(item => item.at !== null && item.at > now)
    || today.findLast(item => item.at !== null)
    || today[0]
    || releases.find(item => item.day > day)
    || releases.at(-1);
}

export function playbookZones(instrument, day, price) {
  if (instrument?.sourceDate !== day || instrument.futures) return {supply: null, demand: null};
  const {supply, demand} = locate(price, instrument);
  return {supply, demand};
}

const FIVE_MINUTES = 300;
const barDuration = bar => bar.end - bar.timestamp;

export function releaseReaction(history, symbol, release) {
  if (!['ok', 'stale'].includes(history?.status) || history.symbol !== symbol || history.timeframe !== '5m'
      || history.from !== release.day || history.to !== release.day || !Number.isFinite(history.observedThrough)
      || release.at === null || release.estimated) return null;
  const at = release.at / 1000;
  const bars = (history.candles || []).filter(bar => bar.sessionDate === release.day && bar.timestamp >= at - 20 * 60
    && bar.timestamp < at + 30 * 60 && bar.end <= history.observedThrough && bar.complete === true && !bar.partial
    && barDuration(bar) === FIVE_MINUTES && bar.ohlc?.length === 4 && bar.ohlc.every(value => Number.isFinite(value) && value > 0))
    .sort((a,b) => a.timestamp - b.timestamp);
  const marker = bars.find(bar => bar.timestamp <= at && bar.end > at);
  const baseline = bars.find(bar => bar.end === at);
  const previous = baseline?.ohlc[1] ?? null;
  const change = bar => previous === null || !bar ? null : (bar.ohlc[1] / previous - 1) * 100;
  // Both measurements use closed, consecutive candles from a single session.
  const after = [0, 1, 2].map(index => bars.find(bar => bar.timestamp === at + index * FIVE_MINUTES
    && bar.sessionType === baseline?.sessionType));
  const gap = bars.some((bar,index) => index > 0 && bars[index-1].end !== bar.timestamp);
  return {bars, marker, previous, gap, after5: change(after[0]), after15: after.every(Boolean) ? change(after[2]) : null};
}
