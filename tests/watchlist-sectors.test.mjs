import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMarketService, marketDataMiddleware, withCurrentQuotes} from '../server/market-data.mjs';
import {yahooPayload} from './fixtures/market.mjs';
import {SECTOR_ETFS} from '../src/data/sector-etfs.mjs';
import {readWatchlist} from '../src/data/watchlist.mjs';
import {sectorActivity, sectorEtfActivity, sectorSession, snapshotSector, starterSector} from '../src/data/watchlist-sectors.mjs';

const now = Date.parse('2026-12-01T17:10:00Z');
const reading = (changePercent, fields = {}, status = 'ok') => ({status, quote:{sessionDate:'2026-12-01', observedAt:'2026-12-01T17:09:00Z', changePercent, ...fields}});

test('The full starter watchlist has a sector for each equity and a separate listing group for other assets', () => {
  const watchlist = readWatchlist(readFileSync(new URL('../server/seed/watchlist.txt', import.meta.url), 'utf8'));
  const result = sectorActivity(watchlist, {}, {}, now);
  assert.equal(result.classified, 38);
  assert.deepEqual(Object.fromEntries(result.other.map(([name, rows]) => [name, rows.length])), {Crypto:2, 'Funds / ETFs':7, Futures:5});
  assert.equal(result.pendingSectors, 0);
  const [wrongVenue] = readWatchlist('NYSE:NVDA');
  assert.equal(starterSector(wrongVenue), undefined);
});

test('Sector rank uses same-session changes, breadth, and coverage and avoids a single-stock rotation callout', () => {
  const watchlist = readWatchlist('NASDAQ:NVDA,NASDAQ:AMD,NASDAQ:MSFT,NASDAQ:MU,NASDAQ:COIN,NASDAQ:HOOD,NYSE:ABBV,NASDAQ:TSLA,NASDAQ:AMZN,###FUND,NASDAQ:QQQ,###CRYPTO,BITSTAMP:BTCUSD');
  const quotes = {'NASDAQ:NVDA':reading(-3), 'NASDAQ:AMD':reading(-1), 'NASDAQ:MSFT':reading(0), 'NASDAQ:MU':reading(90, {}, 'stale'),
    'NASDAQ:COIN':reading(2), 'NASDAQ:HOOD':reading(1), 'NYSE:ABBV':reading(9),
    'NASDAQ:TSLA':reading(9, {sessionDate:'2026-11-30'}), 'NASDAQ:AMZN':reading(8, {observedAt:'2026-12-01T15:40:00Z'}),
    QQQ:reading(20), SPY:reading(-0.4), 'BITSTAMP:BTCUSD':reading(15)};
  const result = sectorActivity(watchlist, quotes, {}, now);
  assert.equal(result.compared, 6);
  assert.equal(result.classified, 9);
  assert.equal(result.ranked[0].name, 'Health Care');
  assert.equal(result.rotation.leader.name, 'Financials');
  assert.equal(result.rotation.laggard.name, 'Technology');
  assert.equal(result.benchmark.changePercent, -0.4);
  const tech = result.rotation.laggard;
  assert.deepEqual([tech.average, tech.up, tech.down, tech.flat], [-4 / 3, 0, 2, 1]);
  assert.deepEqual(tech.members.map(member => member.entry.symbol), ['MSFT','AMD','NVDA','MU']);
  assert.equal(result.ranked.at(-1).average, null);
  const sparse = sectorActivity(watchlist, {...quotes, 'NASDAQ:HOOD':reading(1, {}, 'stale')}, {}, now);
  assert.equal(sparse.rotation, null);
});

test('Premarket and market holidays use the latest completed regular session', () => {
  const premarket = Date.parse('2026-11-30T12:00:00Z');
  const reference = {sessionDate:'2026-11-27', observedAt:'2026-11-27T18:00:00Z', changePercent:-1, provider:'Yahoo Finance'};
  const result = sectorActivity(readWatchlist('NASDAQ:AMD'), {'NASDAQ:AMD':reading(14, {sessionType:'pre', regularReference:reference})}, {}, premarket);
  assert.equal(result.session.day, '2026-11-27');
  assert.equal(result.ranked[0].average, -1);
  assert.equal(sectorSession(Date.parse('2026-11-26T19:00:00Z')).day, '2026-11-25');
  assert.equal(sectorSession(Date.parse('2026-11-30T14:30:00Z')).day, '2026-11-30');
  assert.equal(sectorSession(Date.parse('2029-01-02T18:00:00Z')), null);
});

test('New listings use validated company sector metadata and unknown listings stay visible', () => {
  const watchlist = readWatchlist('NYSE:XOM,NASDAQ:XOM,LSE:SHEL');
  const [entry, wrongVenue] = watchlist;
  const snapshot = {status:'ok', data:{symbol:'XOM', exchange:'NYQ', type:'EQUITY', profile:{sector:'Energy'}}};
  const sector = snapshotSector(entry, snapshot);
  assert.equal(sector, 'Energy');
  assert.equal(snapshotSector(wrongVenue, snapshot), null);
  assert.equal(snapshotSector(entry, {...snapshot, data:{...snapshot.data, type:'ETF'}}), null);
  assert.equal(snapshotSector(entry, {...snapshot, data:{...snapshot.data, symbol:'CVX'}}), null);
  const result = sectorActivity(watchlist, {}, {'NYSE:XOM':sector}, now);
  assert.equal(result.ranked[0].name, 'Energy');
  assert.equal(result.pendingSectors, 1);
  assert.deepEqual(result.other[0][1].map(member => member.entry.id), ['NASDAQ:XOM','LSE:SHEL']);
});

test('Only the sector view can add a Yahoo regular value alongside an IBKR extended quote', async () => {
  const key = 'NASDAQ:AMD';
  const live = reading(null, {price:102, sessionType:'post', provider:'IBKR', live:true, kind:'equity'});
  const reference = {price:101, sessionDate:'2026-12-01', observedAt:'2026-12-01T21:00:00Z', changePercent:1, provider:'Yahoo Finance'};
  let calls = 0, status = 'ok';
  const service = withCurrentQuotes({quote:async () => { calls++; return {status, quote:{sessionType:'post', provider:'Yahoo Finance', regularReference:reference}}; }}, () => ({[key]:live}), () => now);
  const middleware = marketDataMiddleware(service);
  async function getQuotes(query = '') {
    let body;
    await middleware({url:`/api/market/quotes?symbols=${key}${query}`, method:'GET'}, {setHeader(){}, end(payload){body = JSON.parse(payload);}}, () => assert.fail('Quote route missed'));
    return body.quotes[key];
  }
  assert.deepEqual((await getQuotes()).quote, live.quote);
  assert.equal(calls, 0);
  assert.deepEqual((await getQuotes('&view=sectors')).quote, {...live.quote, regularReference:reference});
  assert.equal(calls, 1);
  status = 'stale';
  assert.deepEqual((await getQuotes('&view=sectors')).quote, live.quote);
  live.quote.sessionType = 'regular';
  assert.deepEqual((await getQuotes('&view=sectors')).quote, live.quote);
  assert.equal(calls, 2);
});

test('Market rotation covers the 11 sector ETFs independently and ranks only comparable moves', () => {
  assert.deepEqual(SECTOR_ETFS.map(entry => entry.symbol).sort(), ['XLB','XLC','XLE','XLF','XLI','XLK','XLP','XLRE','XLU','XLV','XLY']);
  const empty = sectorEtfActivity({}, now);
  assert.equal(empty.ranked.length, 11);
  assert.equal(empty.compared, 0);
  assert.ok(empty.ranked.every(row => row.change === null && row.relative === null));

  const quotes = {SPY:reading(-0.5), 'NYSEARCA:XLE':reading(2), 'NYSEARCA:XLU':reading(0), 'NYSEARCA:XLK':reading(-2),
    'NYSEARCA:XLI':reading(50, {}, 'stale'), 'NYSEARCA:XLRE':reading(50, {sessionDate:'2026-11-30'}),
    'NYSEARCA:XLP':reading(50, {observedAt:'2026-12-01T15:40:00Z'}), 'AMEX:XLB':reading(50)};
  const result = sectorEtfActivity(quotes, now);
  assert.equal(result.compared, 3);
  assert.deepEqual(result.ranked.slice(0, 3).map(row => [row.entry.symbol, row.change, row.relative]), [['XLE',2,2.5],['XLU',0,0.5],['XLK',-2,-1.5]]);
  assert.ok(result.ranked.slice(3).every(row => row.relative === null));
  const withoutSpy = sectorEtfActivity({...quotes, SPY:reading(-0.5, {}, 'stale')}, now);
  assert.equal(withoutSpy.ranked[0].change, 2);
  assert.ok(withoutSpy.ranked.every(row => row.relative === null));
});

test('Sector ETF comparisons use the regular-session move behind an extended-hours quote', () => {
  const sessionDate = '2026-12-01';
  const regularReference = changePercent => ({sessionDate, observedAt:'2026-12-01T21:00:00Z', changePercent, provider:'Yahoo Finance'});
  const quotes = {SPY:reading(40, {sessionType:'post', regularReference:regularReference(1)}),
    'NYSEARCA:XLE':reading(-40, {sessionType:'post', regularReference:regularReference(2)})};
  const result = sectorEtfActivity(quotes, Date.parse('2026-12-01T21:10:00Z'));
  assert.deepEqual([result.ranked[0].change, result.ranked[0].relative], [2,1]);
});

test('Yahoo sector ETF quotes require the verified USD NYSE Arca fund, even from shared cache', async () => {
  const payload = yahooPayload('XLK', {start:Date.parse('2026-12-01T14:30:00Z') / 1000, minutes:150});
  const meta = payload.chart.result[0].meta;
  for (const [fields, expected] of [[{},'ok'], [{exchangeName:'NYQ'},'unavailable'], [{currency:'CAD'},'unavailable'], [{instrumentType:'EQUITY'},'unavailable']]) {
    Object.assign(meta, {exchangeName:'PCX', currency:'USD', instrumentType:'ETF'}, fields);
    let calls = 0;
    const service = createMarketService({now:() => now, fetcher:async () => { calls++; return Response.json(payload); }});
    assert.ok((await service.quote('AMEX:XLK')).quote);
    assert.equal((await service.quote('NYSEARCA:XLK')).status, expected);
    assert.equal(calls, 1);
  }
});
