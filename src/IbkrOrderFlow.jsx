import {useEffect, useRef, useState} from 'react';
import {X} from '@phosphor-icons/react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import './ibkr-order-flow.css';

const price = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 6});
const shares = new Intl.NumberFormat('en-US', {maximumFractionDigits: 6});
const connectionText = {
  disabled: 'IBKR live data is disabled here.',
  connecting: 'Connecting to Mac TWS…',
  unavailable: 'Feed unavailable. Retrying automatically.',
};
const statusText = {live: 'Live', stale: 'Stale', waiting: 'Waiting', unavailable: 'Unavailable'};

export function useOrderFlow(symbol) {
  const [feed, setFeed] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    let busy = false;
    async function refresh() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const response = await apiFetch(`/api/market/ibkr-order-flow?symbol=${symbol}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (!response.ok) throw new Error('Order flow unavailable');
        const next = await response.json();
        if (next?.symbol !== symbol || (next.status === 'connected' ? !next.quote || !Array.isArray(next.tape?.trades) : !Object.hasOwn(connectionText, next.status))) {
          throw new Error('Invalid order flow response');
        }
        if (!controller.signal.aborted && !document.hidden) setFeed(next);
      } catch {
        if (!controller.signal.aborted) setFeed({symbol, status: 'unavailable'});
      } finally {
        busy = false;
        if (!controller.signal.aborted && !document.hidden) timer = setTimeout(refresh, 1000);
      }
    }
    function onVisibility() {
      clearTimeout(timer);
      if (document.hidden) {
        const markStale = part => part.status === 'live' ? {...part, status:'stale'} : part;
        setFeed(last => last?.status === 'connected' ?
          {...last, quote:markStale(last.quote), tape:markStale(last.tape)} : last);
      }
      else refresh();
    }
    refresh();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [symbol]);
  return feed?.symbol === symbol ? feed : null;
}

function FeedStatus({status}) {
  return <span className="order-flow-status" data-status={status} role="status">{statusText[status]}</span>;
}

function feedNotice(feed, waiting) {
  if (feed.status !== 'unavailable') return waiting;
  return `IBKR could not provide this feed${feed.issueCode ? ` (code ${feed.issueCode})` : ''}.`;
}

function QuoteCard({quote, clockStamp}) {
  const best = quote.reading;
  return <section className="order-flow-quote" aria-labelledby="order-flow-quote-title">
    <div className="order-flow-subhead">
      <h4 id="order-flow-quote-title">Best bid &amp; ask</h4>
      <FeedStatus status={quote.status}/>
    </div>
    {best ? <>
      <dl className="order-flow-prices numeric">
        <div><dt>Bid</dt><dd className="green">{price.format(best.bid)}</dd><dd>{shares.format(best.bidSize)} shares</dd></div>
        <div><dt>Ask</dt><dd className="red">{price.format(best.ask)}</dd><dd>{shares.format(best.askSize)} shares</dd></div>
        <div><dt>Spread</dt><dd>{price.format(best.ask - best.bid)}</dd></div>
        <div><dt>Midpoint</dt><dd>{price.format((best.ask + best.bid) / 2)}</dd></div>
      </dl>
      <time className="order-flow-quote-time" dateTime={new Date(best.at).toISOString()}>{clockStamp(best.at)}</time>
    </> : <p className="order-flow-notice">{feedNotice(quote, 'Waiting for IBKR’s first bid and ask.')}</p>}
  </section>;
}

function TradeTape({tape, clockTime, clockStamp}) {
  return <section aria-labelledby="order-flow-tape-title">
    <div className="order-flow-subhead">
      <h4 id="order-flow-tape-title">Time &amp; Sales</h4>
      <FeedStatus status={tape.status}/>
    </div>
    {tape.trades.length ? <div className="order-flow-tape" tabIndex={0} role="region" aria-label="Recent trades">
      <table className="numeric">
        <thead><tr><th scope="col">Time</th><th scope="col">Price</th><th scope="col">Shares</th><th scope="col">Venue</th></tr></thead>
        <tbody>{tape.trades.map(trade => <tr key={trade.id}>
          <td><time dateTime={new Date(trade.at).toISOString()} title={clockStamp(trade.at)}>{clockTime(trade.at, true)}</time></td>
          <td>{price.format(trade.price)}</td><td>{shares.format(trade.size)}</td><td>{trade.venue || '—'}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="order-flow-notice">{feedNotice(tape, 'Waiting for the next IBKR trade.')}</p>}
  </section>;
}

export function IbkrOrderFlow({symbol, extra, onSymbol, onClose}) {
  const heading = useRef(null);
  const feed = useOrderFlow(symbol);
  const {clockTime, clockDate, zoneLabel} = useDisplayTime();
  const clockStamp = at => `${clockDate(at)} · ${clockTime(at, true)}`;
  useEffect(() => { heading.current?.focus(); }, []);

  return <section className="order-flow-panel" id="overview-order-flow" aria-labelledby="order-flow-title">
    <header className="order-flow-header">
      <div><h3 id="order-flow-title" tabIndex={-1} ref={heading}>Order flow</h3><p>IBKR · U.S. shares · {zoneLabel}</p></div>
      <button type="button" className="icon-button" aria-label="Close order flow" onClick={onClose}><X size={18}/></button>
    </header>
    <div className="segmented order-flow-symbols" role="group" aria-label="Order flow symbol">
      {['SPY', 'QQQ',extra?.id].filter(Boolean).map(item => <button type="button" key={item} aria-pressed={symbol === item} className={symbol === item ? 'selected' : ''}
        onClick={() => onSymbol(item)}>{item.split(':').at(-1)}</button>)}
    </div>
    {feed?.status === 'connected' ? <>
      <QuoteCard quote={feed.quote} clockStamp={clockStamp}/>
      <TradeTape tape={feed.tape} clockTime={clockTime} clockStamp={clockStamp}/>
    </> : <p className="order-flow-notice" role="status">{connectionText[feed?.status || 'connecting']}{feed?.connectionCode ? ` (IBKR code ${feed.connectionCode})` : ''}</p>}
  </section>;
}
