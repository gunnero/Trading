import {addDays, marketDay} from './calendar.mjs';
import {stockEntry} from './instruments.mjs';
import {tradingDay} from './market-session.mjs';
import {isExtendedQuote, listingQuote} from './quotes.mjs';
import {SECTOR_ETFS} from './sector-etfs.mjs';

// Desk classifications keyed by the exact listings supplied with the watchlist.
const starterSectors = {
  Technology: 'NASDAQ:AAPL NASDAQ:AMD NASDAQ:ARM NASDAQ:AVGO NASDAQ:CRWD NASDAQ:CRWV NASDAQ:INTC NASDAQ:IREN NASDAQ:MRVL NASDAQ:MSFT NASDAQ:MU NASDAQ:NBIS NASDAQ:NVDA NASDAQ:PANW NASDAQ:PLTR NASDAQ:SMCI NASDAQ:SNDK NYSE:DELL NYSE:HPE NYSE:IBM NYSE:NOW NYSE:SNOW NYSE:TSM',
  'Communication Services': 'NASDAQ:GOOG NASDAQ:META NASDAQ:NFLX',
  'Consumer Discretionary': 'NASDAQ:AMZN NASDAQ:TSLA NYSE:MCD',
  'Consumer Staples': 'NASDAQ:WMT',
  Financials: 'NASDAQ:COIN NASDAQ:HOOD NASDAQ:MSTR NASDAQ:SOFI NYSE:CRCL',
  'Health Care': 'NYSE:ABBV NYSE:HIMS',
  Industrials: 'NASDAQ:SPCX',
};
const starterByListing = new Map(Object.entries(starterSectors).flatMap(([sector, listings]) => listings.split(' ').map(id => [id, sector])));
const providerSectors = new Map([
  ['Technology', 'Technology'], ['Communication Services', 'Communication Services'],
  ['Consumer Cyclical', 'Consumer Discretionary'], ['Consumer Defensive', 'Consumer Staples'],
  ['Financial Services', 'Financials'], ['Healthcare', 'Health Care'], ['Industrials', 'Industrials'],
  ['Basic Materials', 'Materials'], ['Energy', 'Energy'], ['Real Estate', 'Real Estate'], ['Utilities', 'Utilities'],
]);
const providerVenues = {
  NASDAQ: ['NMS', 'NGM', 'NCM', 'NASDAQ'], NYSE: ['NYQ', 'NYSE'], NYSEARCA: ['PCX'],
  AMEX: ['ASE'], NYSEAMERICAN: ['ASE'], CBOE: ['BTS', 'BATS', 'CBOE'], BATS: ['BTS', 'BATS'],
};
const contextLabels = {FUND:'Funds / ETFs', FUTURES:'Futures', CRYPTO:'Crypto'};

export const starterSector = entry => stockEntry(entry) ? starterByListing.get(entry.id) : undefined;

export function snapshotSector(entry, snapshot) {
  const {symbol, exchange, type, profile} = snapshot?.data || {};
  if (!stockEntry(entry) || !['ok', 'stale'].includes(snapshot?.status) || type !== 'EQUITY' ||
    symbol !== entry.symbol.replaceAll('.', '-') || !providerVenues[entry.exchange]?.includes(exchange)) return null;
  return providerSectors.get(profile?.sector) || null;
}

export function sectorSession(now) {
  const today = marketDay(now);
  for (let offset = 0; offset < 10; offset++) {
    const session = tradingDay(addDays(today, -offset));
    if (session.kind === 'unknown') return null;
    if (session.kind === 'session' && now >= Date.parse(session.open)) return session;
  }
  return null;
}

function regularReading(result, session, now) {
  const quote = result?.quote;
  if (!session || result?.status !== 'ok' || !quote) return null;
  const reading = isExtendedQuote(quote) ? quote.regularReference : quote;
  if (!reading || reading.sessionDate !== session.day || !Number.isFinite(reading.changePercent)) return null;
  const observedAt = Date.parse(reading.observedAt);
  const cutoff = Math.min(now, Date.parse(session.close));
  if (!Number.isFinite(observedAt) || observedAt < Math.max(Date.parse(session.open), cutoff - 30 * 60000) || observedAt > now + 5 * 60000) return null;
  return reading;
}

export function sectorActivity(watchlist, quotes, classifications, now) {
  const session = sectorSession(now);
  const sectors = new Map(), other = new Map();
  let classified = 0, compared = 0, pendingSectors = 0;
  for (const entry of watchlist) {
    const sector = starterSector(entry) || classifications[entry.id];
    const result = listingQuote(entry, quotes);
    const reading = regularReading(result, session, now);
    const member = {entry, result, reading, change:reading?.changePercent ?? null};
    if (sector) {
      if (!sectors.has(sector)) sectors.set(sector, []);
      sectors.get(sector).push(member);
      classified++;
      if (reading) compared++;
    } else {
      const stock = ['STOCKS', 'DEPOSITARY RECEIPT'].includes(entry.group);
      const label = stock ? 'Unclassified stocks' : Object.hasOwn(contextLabels, entry.group) ? contextLabels[entry.group] : 'Other listings';
      if (stockEntry(entry) && !Object.hasOwn(classifications, entry.id)) pendingSectors++;
      if (!other.has(label)) other.set(label, []);
      other.get(label).push(member);
    }
  }

  const ranked = [...sectors].map(([name, members]) => {
    const moves = members.flatMap(member => member.change === null ? [] : [member.change]);
    const up = moves.filter(move => move > 0).length;
    const down = moves.filter(move => move < 0).length;
    const ordered = members.toSorted((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
    return {name, members:ordered, count:moves.length, up, down, flat:moves.length-up-down,
      average:moves.length ? moves.reduce((sum, move) => sum + move, 0) / moves.length : null};
  }).sort((a, b) => (b.average ?? -Infinity) - (a.average ?? -Infinity) || a.name.localeCompare(b.name));

  // A single mover or a minority of the sector cannot establish broad leadership.
  const broad = row => row.count >= 2 && row.count > row.members.length / 2;
  const leader = ranked.find(row => broad(row) && row.average > 0 && row.up > row.count / 2);
  const weakest = ranked.findLast(row => broad(row) && row.average < 0 && row.down > row.count / 2);
  const tech = ranked.find(row => row.name === 'Technology' && broad(row) && row.average < 0 && row.down > row.count / 2);
  return {ranked, other:[...other], classified, compared, pendingSectors, session,
    benchmark:regularReading(quotes.SPY, session, now), rotation:leader && weakest ? {leader, laggard:tech || weakest} : null};
}

export function sectorEtfActivity(quotes, now) {
  const session = sectorSession(now);
  const benchmark = regularReading(quotes.SPY, session, now);
  let compared = 0;
  const ranked = SECTOR_ETFS.map(entry => {
    const result = quotes[entry.id];
    const reading = regularReading(result, session, now);
    const change = reading?.changePercent ?? null;
    if (reading) compared++;
    return {entry, result, reading, change, relative:reading && benchmark ? change - benchmark.changePercent : null};
  }).sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity) || a.entry.sector.localeCompare(b.entry.sector));
  return {ranked, compared, session, benchmark};
}
