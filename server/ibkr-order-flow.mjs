import {liveListing} from './live-watchlist.mjs';
import {readWatchlist} from '../src/data/watchlist.mjs';
import {optionListings} from '../src/data/option-listings.mjs';
import {fileURLToPath} from 'node:url';

const symbols = ['SPY', 'QQQ'];
const script = fileURLToPath(new URL('./ibkr-order-flow.py', import.meta.url));
const maxRows = 100;
const freshFor = 15_000;
const retryAfter = 20_000;
// Outlast both subscriptions' startup pacing even when a view closes immediately.
const idleAfter = 45_000;

const positive = (value, limit) => Number.isFinite(value) && value > 0 && value < limit;
const sourceTime = (value, now) => Number.isSafeInteger(value) && value >= now - 120_000 && value <= now + 1000;
const issueCode = value => Number.isInteger(value) ? value : null;

function createReading() {
  return {trades: [], quote: null, listingIssue: null, tapeIssue: null, quoteIssue: null};
}

function addTicks(reading, message, now, nextId) {
  if (Array.isArray(message.trades) && message.trades.length <= 120) {
    const trades = message.trades.flatMap(row => {
      if (!Array.isArray(row) || row.length !== 4) return [];
      const [at, price, size, rawVenue] = row;
      if (!sourceTime(at, now) || !positive(price, 1e6) || !positive(size, 1e9)) return [];
      const venue = typeof rawVenue === 'string' && /^[A-Z0-9._/-]{1,16}$/.test(rawVenue) ? rawVenue : null;
      return [{id: nextId(), at, price, size, venue}];
    });
    if (trades.length) {
      reading.tapeIssue = null;
      reading.trades = [...trades, ...reading.trades].sort((a, b) => b.at - a.at || b.id - a.id).slice(0, maxRows);
    }
  }
  if (!Array.isArray(message.quote)) return;
  if (message.quote.length === 0) {
    reading.quote = null;
    return;
  }
  const [at, bid, ask, bidSize, askSize] = message.quote;
  if (message.quote.length !== 5 || !sourceTime(at, now) || at < (reading.quote?.at ?? 0)
    || !positive(bid, 1e6) || !positive(ask, 1e6) || bid > ask
    || !positive(bidSize, 1e9) || !positive(askSize, 1e9)) return;
  reading.quoteIssue = null;
  reading.quote = {at, bid, ask, bidSize, askSize};
}

function feedStatus(issue, at, now) {
  if (issue) return 'unavailable';
  if (at === undefined) return 'waiting';
  return now - at <= freshFor ? 'live' : 'stale';
}

export function createIbkrOrderFlow({enabled, python, port, clientId, launch, now, watchText=()=>''}) {
  // Reuse the same two read-only TWS clients for the chart and expanded outlook.
  const workers = symbols.map((symbol, index) => ({
    symbol, lastRead: -Infinity, id: Number(clientId) + 2 + index, worker: null,
    stopping: false, connected: false, code: null, reading: createReading(),
  }));
  const retries = new Map();
  let lastText, listings;
  function resolve(key) {
    if(symbols.includes(key))return {symbol:key};
    const text=watchText();
    if(text!==lastText){
      listings=optionListings(readWatchlist(text));
      lastText=text;
    }
    const entry=listings.get(key);
    return entry&&liveListing(entry);
  }
  let closed = false;
  let sequence = 0;

  function stop(feed) {
    if (!feed.worker || feed.stopping) return;
    feed.stopping = true;
    feed.connected = false;
    feed.reading = createReading();
    feed.worker.kill();
  }

  function start(feed, listing) {
    const worker = launch(python, ['-I', script, String(port), String(feed.id), listing.symbol, ...(listing.venue?[listing.venue]:[])], {
      stdio: ['ignore', 'pipe', 'ignore'], env: {PATH: '/usr/bin:/bin', LANG: 'C.UTF-8'},
    });
    feed.worker = worker;
    let buffer = '';
    const startup = setTimeout(() => { if (!feed.connected) stop(feed); }, 12_000);
    startup.unref();
    function finish() {
      if (feed.worker !== worker) return;
      clearTimeout(startup);
      feed.worker = null;
      feed.connected = feed.stopping = false;
      feed.reading = createReading();
      retries.set(feed.symbol,now()+retryAfter);
    }
    worker.once('error', finish);
    worker.once('close', finish);
    worker.stdout.setEncoding('utf8');
    worker.stdout.on('data', chunk => {
      if (feed.worker !== worker || feed.stopping || closed) return;
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      if (buffer.length > 20_000) return stop(feed);
      for (const line of lines) {
        if (line.length > 20_000) return stop(feed);
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message?.event === 'ready') {
          clearTimeout(startup);
          feed.connected = true;
          feed.lastHeartbeat = now();
          feed.code = null;
        } else if (message?.event === 'disconnected') {
          feed.code = issueCode(message.code);
          return stop(feed);
        } else if (feed.connected && message?.event === 'heartbeat') {
          feed.lastHeartbeat = now();
        } else if (feed.connected && message?.event === 'ticks') {
          addTicks(feed.reading, message, now(), () => ++sequence);
        } else if (feed.connected && message?.event === 'issue') {
          const code = issueCode(message.code);
          if (message.feed === 'listing') feed.reading = {...createReading(), listingIssue: {code}};
          if (message.feed === 'tape') Object.assign(feed.reading, {trades: [], tapeIssue: {code}});
          if (message.feed === 'quote') Object.assign(feed.reading, {quote: null, quoteIssue: {code}});
        }
      }
    });
  }

  function read(symbol) {
    const listing=resolve(symbol);
    if(!listing)return null;
    const clock = now();
    for(const [key,until] of retries)if(until<=clock)retries.delete(key);
    let feed=workers.find(w=>w.symbol===symbol);
    if(!feed){
      feed=workers.find(w=>!w.worker)||workers.find(w=>clock-w.lastRead>3000);
      if(feed?.worker)stop(feed);
      if(!feed||feed.worker)return {symbol,status:'unavailable'};
      clearTimeout(feed.idle);
      feed.symbol=symbol;
      feed.code=null;
      feed.reading=createReading();
    }
    feed.lastRead=clock;
    const available = enabled && feed.id <= 2_147_483_647 && !closed;
    if (available) {
      if (feed.connected && clock - feed.lastHeartbeat >= 45_000) stop(feed);
      if (!feed.worker && !retries.has(symbol)) start(feed, listing);
      clearTimeout(feed.idle);
      feed.idle = setTimeout(() => stop(feed), idleAfter);
      feed.idle.unref();
    }
    const status = !available ? 'disabled' : feed.connected ? 'connected' : feed.worker && !feed.stopping ? 'connecting' : 'unavailable';
    const {trades, quote, listingIssue, tapeIssue, quoteIssue} = feed.reading;
    const tapeError = listingIssue || tapeIssue;
    const quoteError = listingIssue || quoteIssue;
    return {symbol, status, connectionCode: feed.code,
      tape: {status: feedStatus(tapeError, trades[0]?.at, clock), issueCode: tapeError?.code ?? null, trades},
      quote: {status: feedStatus(quoteError, quote?.at, clock), issueCode: quoteError?.code ?? null, reading: quote},
    };
  }

  function handle(req, res, url) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') {
      res.writeHead(405, {Allow: 'GET'});
      res.end();
      return;
    }
    const symbol = url.searchParams.get('symbol');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const result=read(symbol);
    if (!result) {
      res.writeHead(400);
      res.end(JSON.stringify({message: 'Choose SPY, QQQ or a saved U.S. listing.'}));
      return;
    }
    res.end(JSON.stringify(result));
  }

  function close() {
    closed = true;
    for (const feed of workers.values()) {
      clearTimeout(feed.idle);
      stop(feed);
    }
  }
  return {handle, read, close};
}
