import {RecordTable} from './RecordTable';
import {useEffect, useId, useMemo, useState} from 'react';
import {ArrowUpRight, ArrowsLeftRight, CaretDown, CaretRight} from '@phosphor-icons/react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {stockEntry} from './data/instruments.mjs';
import {formatDate} from './data/market';
import {listingQuote, quoteSourceLabel} from './data/quotes.mjs';
import {SECTOR_ETF_SOURCE} from './data/sector-etfs.mjs';
import {sectorActivity, sectorEtfActivity, snapshotSector, starterSector} from './data/watchlist-sectors.mjs';
import './watchlist-sectors.css';

const signedPercent = new Intl.NumberFormat('en-US', {style:'percent', signDisplay:'exceptZero', minimumFractionDigits:2, maximumFractionDigits:2});
const signedPoints = new Intl.NumberFormat('en-US', {signDisplay:'exceptZero', minimumFractionDigits:2, maximumFractionDigits:2});
const percent = value => value === null ? '—' : signedPercent.format(value / 100);
const tone = value => value > 0 ? 'green' : value < 0 ? 'red' : 'muted';

function useSectorClassifications(watchlist, active) {
  const [classifications, setClassifications] = useState({});
  useEffect(() => {
    if (!active) return;
    const queue = watchlist.filter(entry => stockEntry(entry) && !starterSector(entry));
    const controller = new AbortController();
    async function lookup() {
      while (queue.length && !controller.signal.aborted) {
        const entry = queue.shift();
        let sector = null;
        try {
          const response = await apiFetch(`/api/company?${new URLSearchParams({symbol:entry.id})}`, {
            signal:AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
          });
          if (response.ok) sector = snapshotSector(entry, await response.json());
        } catch { /* Keep the listing available under Unclassified stocks. */ }
        if (!controller.signal.aborted) setClassifications(previous => ({...previous, [entry.id]:sector}));
      }
    }
    lookup();
    lookup();
    return () => controller.abort();
  }, [watchlist, active]);
  return classifications;
}

function Members({members, onInspect, context=false}) {
  const {quoteStamp} = useDisplayTime();
  const prefix = useId();
  return <ul className="sector-members">
    {members.map(({entry, result, reading, change}) => {
      const quote = context ? result?.quote : reading;
      const move = context ? (result?.status === 'ok' && Number.isFinite(quote?.changePercent) ? quote.changePercent : null) : change;
      const source = quote === result?.quote ? quoteSourceLabel(result) : quote?.provider;
      const moveId = `${prefix}-${entry.id}-move`, sourceId = `${prefix}-${entry.id}-source`;
      return <li key={entry.id}>
        <button type="button" className="sector-member" aria-label={`Open ${entry.id} details`} aria-describedby={`${moveId} ${sourceId}`} onClick={() => onInspect(entry)}>
          <span><strong>{entry.symbol}</strong><small>{entry.exchange}</small></span>
          <span className="sector-member-move"><strong id={moveId} className={`numeric ${tone(move)}`}>{move === null ? <span aria-hidden="true">—</span> : percent(move)}</strong><CaretRight size={14} aria-hidden="true"/></span>
          <small id={sourceId} className="sector-member-source">{quote ? [quoteStamp(quote), source, result?.status === 'stale' ? 'Cached / old' : null].filter(Boolean).join(' · ')
            : result?.status === 'loading' ? 'Loading quote…' : 'Comparable quote unavailable'}</small>
        </button>
      </li>;
    })}
  </ul>;
}

function SectorMove({value, scale, label}) {
  return <span className="sector-average">
    <span className="sector-bar" aria-hidden="true">{value !== null && <i className={tone(value)} style={{'--move':`${Math.abs(value) / scale * 50}%`}}/>}</span>
    <strong className={`numeric ${tone(value)}`}><span className="sr-only">{label} </span>{value === null ? <><span aria-hidden="true">—</span><span className="sr-only">unavailable</span></> : percent(value)}</strong>
  </span>;
}

function SectorEtfRows({ranked, scale, onInspect}) {
  const {quoteStamp} = useDisplayTime();
  return <>
    <RecordTable className="sector-ranked" tableClassName="sector-etf-table" label="S&P 500 sector ETFs" rows={ranked} columns={[
      ['S&P 500 sector',row=>row.entry.sector+' '+row.entry.symbol],['ETF move',row=>row.change],['vs SPY',row=>row.relative],
    ]}>{(({entry, result, reading, change, relative}) => {
          const source = reading === result?.quote ? quoteSourceLabel(result) : reading?.provider;
          const status = result?.status === 'stale' ? 'Cached / old quote' : !result || result.status === 'loading' ? 'Loading quote…' : 'Comparable quote unavailable';
          return <tr key={entry.id}>
            <th scope="row"><button type="button" className="sector-etf-link" aria-label={`Open ${entry.symbol} details`} onClick={() => onInspect(entry)}>
              <span>{entry.sector}</span><span className="sector-etf-symbol">{entry.symbol}<CaretRight size={13} aria-hidden="true"/></span>
            </button><small>{reading ? [source, quoteStamp(reading)].filter(Boolean).join(' · ') : status}</small></th>
            <td><SectorMove value={change} scale={scale} label="ETF move"/></td>
            <td className={`numeric ${tone(relative)}`}>{relative === null ? '—' : `${signedPoints.format(relative)} pp`}</td>
          </tr>;
        })}</RecordTable>
    <p className="sector-method">Price moves versus the prior regular close. The difference versus SPY is in percentage points. Quote times can vary by source. ETF inflows and outflows require separate data.</p>
    <a className="source-link sector-etf-source" href={SECTOR_ETF_SOURCE} target="_blank" rel="noreferrer">State Street Select Sector SPDR ETFs <ArrowUpRight size={13} aria-hidden="true"/></a>
  </>;
}

export function WatchlistSectors({watchlist, quotes, now, basis, onBasis, onInspect}) {
  const etfView = basis === 'etfs';
  const classifications = useSectorClassifications(watchlist, !etfView);
  const {ranked, other, classified, compared, pendingSectors, session, benchmark, rotation} = useMemo(
    () => etfView ? sectorEtfActivity(quotes, now) : sectorActivity(watchlist, quotes, classifications, now), [etfView, watchlist, quotes, classifications, now],
  );
  const scale = Math.max(0.01, ...ranked.map(row => Math.abs((etfView ? row.change : row.average) ?? 0)));
  const waiting = !etfView && watchlist.some(entry => stockEntry(entry) && (listingQuote(entry, quotes)?.status ?? 'loading') === 'loading');
  const change = benchmark?.changePercent ?? null;
  return <section className="watchlist-sectors" aria-labelledby="watchlist-sector-title">
    <header className="sector-header">
      <div><h3 id="watchlist-sector-title">Sector rotation</h3><p>{session ? `${formatDate(session.day)} · U.S. regular session` : 'Regular-session date unavailable'}</p></div>
      <div className="segmented sector-basis" role="group" aria-label="Sector comparison">
        <button type="button" aria-pressed={!etfView} onClick={() => onBasis('stocks')}>Watchlist stocks</button>
        <button type="button" aria-pressed={etfView} onClick={() => onBasis('etfs')}>Sector ETFs</button>
      </div>
    </header>
    <div className="sector-summary">
      {etfView ? <span>{compared} of {ranked.length} sector ETFs compared</span> : <span title="Classified stocks with a comparable quote">{compared} of {classified} stocks compared</span>}
      <span className="sector-benchmark" title={benchmark?.provider || 'Comparable benchmark unavailable'}>SPY <strong className={`numeric ${tone(change)}`}>{percent(change)}</strong></span>
    </div>
    {etfView ? <SectorEtfRows ranked={ranked} scale={scale} onInspect={onInspect}/> : <>
    {rotation && <p className="sector-rotation-note"><ArrowsLeftRight size={17} aria-hidden="true"/><span>
      <strong>{rotation.laggard.name}</strong> averages <strong className="red numeric">{percent(rotation.laggard.average)}</strong> with {rotation.laggard.down} of {rotation.laggard.count} falling.{' '}
      <strong>{rotation.leader.name}</strong> averages <strong className="green numeric">{percent(rotation.leader.average)}</strong> with {rotation.leader.up} of {rotation.leader.count} rising.
    </span></p>}
    {ranked.length > 0 && <div className="sector-ranked">
      <div className="sector-columns" aria-hidden="true"><span>Sector</span><span>Avg. move</span><span>Breadth</span><span/></div>
      {ranked.map(row => <details key={row.name} className="sector-row">
        <summary>
          <span className="sector-name"><strong>{row.name}</strong><small>{row.count} of {row.members.length} compared</small></span>
          <SectorMove value={row.average} scale={scale} label="Average move"/>
          <span className="sector-breadth numeric">{row.count ? <><span className={row.up ? 'green' : undefined}>{row.up} up</span><span className={row.down ? 'red' : undefined}>{row.down} down</span>{row.flat > 0 && <span>{row.flat} flat</span>}</> : '—'}</span>
          <CaretDown className="sector-caret" size={16} aria-hidden="true"/>
        </summary>
        <Members members={row.members} onInspect={onInspect}/>
      </details>)}
    </div>}
    {!watchlist.length && <p className="sector-empty">Add watchlist symbols to compare their sectors.</p>}
    {watchlist.length > 0 && !compared && <p className="sector-empty">{waiting ? 'Waiting for regular-session quotes…' : pendingSectors ? 'Looking up company sectors…' : 'No comparable quotes for classified stocks this session.'}</p>}
    {other.length > 0 && <div className="sector-other">
      <h4>Other watchlist listings</h4>
      {other.map(([label, members]) => <details key={label}>
        <summary><span>{label} <small>{members.length}</small></span><CaretDown className="sector-caret" size={15} aria-hidden="true"/></summary>
        <Members members={members} onInspect={onInspect} context={label !== 'Unclassified stocks'}/>
      </details>)}
    </div>}
    <p className="sector-method">Average of equally weighted watchlist stock and ADR price moves versus the prior regular close. Breadth counts rising, falling and flat names. Price-based rotation can suggest relative strength. Capital flows require separate data.</p>
    <p className="sector-method">Company sectors come from DESK’s starter classifications and Yahoo Finance company profiles.</p>
    {pendingSectors > 0 && <p className="sector-method">Looking up {pendingSectors} {pendingSectors === 1 ? 'company sector' : 'company sectors'} through Yahoo Finance…</p>}
    </>}
  </section>;
}
