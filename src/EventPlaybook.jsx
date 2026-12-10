import {useEffect, useMemo, useState} from 'react';
import {ArrowDownRight, ArrowRight, ArrowUpRight, CalendarBlank, Minus} from '@phosphor-icons/react';
import {apiFetch} from './auth-client';
import {GridChart} from './Charts';
import {useDisplayTime} from './DisplayTime';
import {SourceLink, useFeed, useMinuteClock} from './Feeds';
import {useMarketQuotes} from './useMarketData';
import {useStockSetup} from './useStockSetup';
import {addDays, marketDay} from './data/calendar.mjs';
import {defaultRelease, macroReleases, playbookZones, releaseReaction} from './data/event-playbook.mjs';
import {formatPrice, parseLevels, zoneText} from './data/market.js';
import {setupSource, stageLabel} from './data/retests.mjs';
import './event-playbook.css';

const symbols = ['SPY', 'QQQ'];
const noEntries = [];
const primaryEntries = {
  SPY: {id: 'NYSEARCA:SPY', symbol: 'SPY', group: 'FUND'},
  QQQ: {id: 'NASDAQ:QQQ', symbol: 'QQQ', group: 'FUND'},
};
const percent = value => value === null ? '—' : new Intl.NumberFormat('en', {signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2}).format(value) + '%';

function useReleaseHistory(symbol, day, active, currentDay) {
  const key = active ? `${symbol}:${day}` : null;
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const query = new URLSearchParams({symbol, interval: '5m', from: day, to: day, session: 'extended'});
    let pending = false;
    async function load() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await apiFetch('/api/market/trade-history?' + query, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]),
        });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted) setState({key, data});
      } catch {
        if (!controller.signal.aborted) setState(previous => ({key, data: previous?.key === key && previous.data.candles?.length
          ? {...previous.data, status: 'stale'} : {status: 'unavailable'}}));
      } finally {
        pending = false;
      }
    }
    void load();
    const timer = day === currentDay ? setInterval(load, 60000) : null;
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [key, day, symbol, currentDay]);
  return key && state?.key === key ? state.data : {status: 'loading'};
}

function ReleaseReadings({release, due}) {
  const rows = release.rows.filter(row => row.actual != null || row.forecast != null || row.previous != null || release.label === 'CPI');
  if (!rows.length) return null;
  return <details className="event-playbook-readings">
    <summary>Release readings</summary>
    <table>
      <thead><tr><th scope="col">Measure</th><th scope="col">Actual</th><th scope="col">Forecast</th><th scope="col">Previous</th></tr></thead>
      <tbody>{rows.map((row, index) => <tr key={row.id || index}>
        <th scope="row">{row.title}{(row.unit || row.period) && <small>{[row.period,row.unit].filter(Boolean).join(' · ')}</small>}</th>
        <td>{due ? row.actual ?? '—' : '—'}</td><td>{row.forecast ?? '—'}</td><td>{row.previous ?? '—'}</td>
      </tr>)}</tbody>
    </table>
  </details>;
}

function Scenarios({supply, demand}) {
  const range = supply && demand && demand.high < supply.low
    ? `${formatPrice(demand.high)}–${formatPrice(supply.low)}` : null;
  return <div className="event-playbook-scenarios" role="group" aria-label="Opening scenarios">
    <div data-tone="up"><h4><ArrowUpRight aria-hidden="true"/> Upside break</h4>
      <strong>{supply ? `Supply ${zoneText(supply)}` : 'Supply reference'}</strong>
      <p>{supply ? `Close above ${formatPrice(supply.high)}` : 'Close above the full supply zone'}, then retest and close back above it.</p></div>
    <div data-tone="wait"><h4><Minus aria-hidden="true"/> Wait</h4>
      <strong>{range || 'Between zones'}</strong>
      <p>Wait while price stays between the zones or while a break is still awaiting confirmation.</p></div>
    <div data-tone="down"><h4><ArrowDownRight aria-hidden="true"/> Downside break</h4>
      <strong>{demand ? `Demand ${zoneText(demand)}` : 'Demand reference'}</strong>
      <p>{demand ? `Close below ${formatPrice(demand.low)}` : 'Close below the full demand zone'}, then retest and close back below it.</p></div>
  </div>;
}

function Reaction({symbol, release, history, reaction, now}) {
  const {clockStamp, zoneLabel} = useDisplayTime();
  const provider = history.provider || 'Yahoo Finance';
  const at = release.at;
  if (history.status === 'loading') return <p className="desk-ai-muted" role="status">Loading {symbol} candles around the scheduled release…</p>;
  return <section className="event-playbook-reaction" aria-label={`${symbol} release reaction`}>
    <header><h3>Price around the release</h3>
      <a className="desk-ai-link" href={`#journal/review/${release.day}`}>Review this session <ArrowRight size={14}/></a></header>
    <div className="event-playbook-reaction-values">
      <div><span>Before release</span><strong>{reaction?.previous != null ? formatPrice(reaction.previous) : '—'}</strong></div>
      <div><span>After 5 minutes</span><strong>{percent(reaction?.after5 ?? null)}</strong></div>
      <div><span>After 15 minutes</span><strong>{percent(reaction?.after15 ?? null)}</strong></div>
    </div>
    {reaction?.bars.length > 0 && <GridChart symbol={symbol} timeframe="5m" candles={reaction.bars} provider={provider}
      eventMarker={reaction.marker && {timestamp: reaction.marker.timestamp, label: release.label, time: at}}/>}
    <p className="desk-ai-muted">
      {provider}{history.status === 'stale' ? ' · Cached history' : ''}
      {reaction?.marker ? ` · Dashed line marks the candle at the scheduled time (${clockStamp(at)} ${zoneLabel})`
        : history.status === 'unavailable' ? ' · Intraday history unavailable' : ' · No completed candle covers the scheduled time'}
      {reaction?.marker?.sessionType === 'pre' ? ' · Pre-market' : reaction?.marker?.sessionType === 'post' ? ' · After-hours' : ''}
      {reaction?.gap ? ' · Gaps in source candles' : ''}
    </p>
    {reaction?.after15 == null && <p className="desk-ai-muted">{now < at + 15 * 60_000
      ? 'Waiting for the 15-minute window to close.' : 'The comparison needs consecutive completed candles around the release.'}</p>}
  </section>;
}

function EventDetail({release, symbol, day, now, sheet, archives}) {
  const {clockStamp, zoneLabel} = useDisplayTime();
  const due = release.at !== null && now >= release.at;
  const observable = due && !release.estimated;
  const useQuote = release.day === day && release.at !== null && !due;
  const history = useReleaseHistory(symbol, release.day, observable, day);
  const reaction = observable ? releaseReaction(history, symbol, release) : null;
  const quoteResult = useMarketQuotes(noEntries, false, [symbol], useQuote, false)[symbol];
  const quote = useQuote && quoteResult.status === 'ok' && quoteResult.quote?.sessionDate === day
    && Date.parse(quoteResult.quote.observedAt) <= now ? quoteResult.quote : null;
  const selectedSheet = useMemo(() => {
    if (sheet.date === release.day) return sheet;
    const archive = archives?.find(item => item.date === release.day);
    return archive ? parseLevels(archive.levelText, archive.levelSourceDates) : null;
  }, [release.day, sheet, archives]);
  const instrument = selectedSheet?.instruments[symbol];
  const reference = reaction?.previous ?? quote?.price;
  const {supply,demand} = playbookZones(instrument, release.day, reference);
  const scanActive = observable && release.day === day && !!(supply || demand);
  const scanSheet = scanActive
    ? {...selectedSheet, instruments: {[symbol]: {...instrument, zones: [supply,demand].filter(Boolean)}}}
    : sheet;
  const setup = useStockSetup(primaryEntries[symbol], scanSheet, '2m', scanActive, {breakFrom: release.at / 1000});
  const hasDatedZones = instrument?.sourceDate === release.day && !instrument.futures && instrument.zones.some(zone => zone.type !== 'G');
  const levelContext = !hasDatedZones
    ? 'A level sheet for this session is needed to show exact zone prices.'
    : !Number.isFinite(reference) ? 'Waiting for a session price before the release to select the nearby saved zones.'
    : `Saved levels ${instrument.sourceDate} · ${instrument.timeframe} · ${formatPrice(reference)} ${quote
      ? `reference from ${quote.provider} at ${clockStamp(quote.observedAt)} ${zoneLabel}` : 'pre-release close'}`;
  const phase = release.at === null ? `Time to be announced${release.estimated ? ' · Estimated date' : ''}` : release.estimated ? 'Estimated schedule'
    : !due ? 'Upcoming' : release.rows.some(row => row.actual != null) ? 'Reported values available' : 'Scheduled time passed';

  return <>
    <div className="event-playbook-release">
      <div><strong>{release.label}</strong>
        {release.at === null ? <span>{release.day} · U.S. calendar date</span> : <time dateTime={new Date(release.at).toISOString()}>{clockStamp(release.at)} {zoneLabel}</time>}
      </div><span className="event-playbook-phase">{phase}</span>
    </div>
    <ReleaseReadings release={release} due={due}/>
    <section className="event-playbook-plan" aria-label={`${symbol} opening plan`}>
      <h3>{symbol} opening plan</h3>
      <p className="desk-ai-muted">{levelContext}</p>
      <Scenarios supply={supply} demand={demand}/>
      <p className="desk-ai-muted">Confirmation uses closed 2-minute regular-session candles, a separate retest, and EMA 9/21 and session VWAP alignment.</p>
      {scanActive && <p className="event-playbook-setup">
        <strong>{setup.stage === 'waiting-break' ? 'Waiting for a post-release break at these zones' : stageLabel(setup.stage)}</strong>
        {setup.zone && <span> · {setup.direction === 'bullish' ? 'Bullish' : 'Bearish'} · {zoneText(setup.zone)}</span>}
        {setupSource(setup) && <span> · {setupSource(setup)} regular-session scan</span>}
      </p>}
    </section>
    {observable && <Reaction symbol={symbol} release={release} history={history} reaction={reaction} now={now}/>}
  </>;
}

export function EventPlaybook({sheet, archives, primarySymbol, refreshVersion}) {
  const now = useMinuteClock();
  const {clockStamp, zoneLabel} = useDisplayTime();
  const day = marketDay(now);
  const from = addDays(day,-7), to = addDays(day,13);
  const feed = useFeed('/api/calendar?' + new URLSearchParams({from,to}));
  const {refresh} = feed;
  useEffect(() => {
    if (refreshVersion) refresh();
  }, [refreshVersion]);
  const releases = macroReleases(feed.data?.events || [], from, to);
  const [selected, setSelected] = useState(null);
  const [symbol, setSymbol] = useState(symbols.includes(primarySymbol) ? primarySymbol : 'SPY');
  const release = releases.find(item => item.id === selected) || defaultRelease(releases, day, now);
  return <section className="desk-ai-card event-playbook" aria-labelledby="event-playbook-title">
    <header><h2 id="event-playbook-title"><CalendarBlank size={18} aria-hidden="true"/> SPY / QQQ event playbook</h2>
      <a className="desk-ai-link" href="#markets/calendar">Economic Calendar <ArrowRight size={14}/></a></header>
    {release ? <>
      <div className="event-playbook-controls">
        {releases.length > 1 && <label>Release <select value={release.id} onChange={event => setSelected(event.target.value)}>
          {releases.map(item => <option value={item.id} key={item.id}>{item.label} · {item.at === null ? item.day : clockStamp(item.at)}</option>)}
        </select></label>}
        <div className="segmented" role="group" aria-label="Playbook symbol">
          {symbols.map(item => <button type="button" key={item} aria-pressed={symbol === item}
            className={symbol === item ? 'selected' : ''} onClick={() => setSymbol(item)}>{item}</button>)}
        </div>
      </div>
      <EventDetail release={release} symbol={symbol} day={day} now={now} sheet={sheet} archives={archives}/>
    </> : <p className="desk-ai-muted" role="status">{feed.status === 'loading' ? 'Checking the CPI and FOMC schedule…'
      : !feed.data ? 'The calendar is temporarily unavailable.' : 'No CPI or FOMC releases in the available dates.'}</p>}
    <div className="desk-ai-attribution event-playbook-source">
      {(feed.sources || (feed.source ? [feed.source] : [])).map(source => <SourceLink key={source.name} href={source.url}>{source.name}</SourceLink>)}
      {feed.fetchedAt && <span>Calendar checked {clockStamp(feed.checkedAt || feed.fetchedAt)} {zoneLabel}</span>}
      {feed.status === 'stale' && <span className="desk-ai-warning">Cached calendar</span>}
      {feed.data?.partialCoverage && <span className="desk-ai-warning">Partial calendar coverage</span>}
    </div>
  </section>;
}
