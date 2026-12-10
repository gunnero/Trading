import {marketDay} from '../src/data/calendar.mjs';
import {marketSession} from '../src/data/market-session.mjs';
import {chartableEntry,SETUP_INTERVALS} from '../src/data/instruments.mjs';
import {parseLevels} from '../src/data/market.js';
import {readWatchlist} from '../src/data/watchlist.mjs';
import {setupSource} from '../src/data/retests.mjs';
import {quoteKey} from '../src/data/quotes.mjs';
import {deskSetups} from './desk-market.mjs';
import {deskError as error} from './desk-memory.mjs';

const configuration = data => JSON.stringify([data.levelText,data.levelSourceDates,data.watchText,data.preferences?.setupInterval]);

export function createDeskAlerts({db, workspace, market, now=Date.now, background=false, scan=deskSetups}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_alert_settings (id INTEGER PRIMARY KEY CHECK(id=1), armed INTEGER, observed INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO desk_alert_settings (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS desk_setup_alerts (id TEXT PRIMARY KEY, detail TEXT NOT NULL)`);
  const config=db.prepare('SELECT armed,observed FROM desk_alert_settings WHERE id=1');
  const set=db.prepare('UPDATE desk_alert_settings SET armed=? WHERE id=1');
  const show=db.prepare('SELECT rowid,detail FROM desk_setup_alerts ORDER BY rowid DESC LIMIT 50');
  const count=db.prepare('SELECT COUNT(*) AS unread FROM desk_setup_alerts WHERE rowid>?');
  const insert=db.prepare('INSERT OR IGNORE INTO desk_setup_alerts VALUES (?,?)');
  const prune=db.prepare('DELETE FROM desk_setup_alerts WHERE rowid < (SELECT rowid FROM desk_setup_alerts ORDER BY rowid DESC LIMIT 1 OFFSET 249)');
  const seen=db.prepare('UPDATE desk_alert_settings SET observed=MAX(observed,?) WHERE id=1');
  let active=false, stopped=false, lastScan=null, scanState='idle';
  function read() {
    const {armed,observed}=config.get();
    return {enabled:armed!==null,lastScan,scanState:armed===null?'idle':scanState,unread:count.get(observed).unread,
      alerts:show.all().map(({rowid,detail})=>({...JSON.parse(detail),sequence:rowid,unread:rowid>observed}))};
  }
  function change(input) {
    if (input.action==='seen' && Number.isSafeInteger(input.through) && input.through>=0) {
      seen.run(Math.min(input.through,show.all()[0]?.rowid || 0));
    } else if (input.action==='enable' || input.action==='disable') {
      const {armed}=config.get();
      if (input.action==='disable') set.run(null);
      else if (armed===null) set.run(now());
      if (background) void tick();
    } else throw error(400,'Choose whether DESK should monitor setup alerts.');
    return read();
  }
  async function tick() {
    if (active || stopped || !market?.setupHistory) return;
    const {armed}=config.get(), at=now();
    if (armed===null) return;
    if (marketSession(at).state!=='open') {scanState='closed';return;}
    active=true;
    scanState='scanning';
    const day=marketDay(at);
    try {
      const data=workspace(), sheet=parseLevels(data.levelText,data.levelSourceDates);
      const watchlist=readWatchlist(data.watchText).filter(chartableEntry);
      const symbols=[...new Set(['QQQ','SPY',...watchlist.map(entry=>entry.symbol)])];
      const interval=SETUP_INTERVALS.includes(data.preferences?.setupInterval)?data.preferences.setupInterval:'2m';
      const result=await scan({market,watchlist,sheet,symbols,interval,day,at,time:value=>new Date(value).toISOString()});
      if (stopped || config.get().armed!==armed || marketSession(now()).state!=='open') return;
      if (configuration(workspace())!==configuration(data)) {scanState='idle';return;}
      for (const match of result.confirmed || []) {
        if (match.sessionDate!==day || match.levelDate!==day || !Number.isFinite(match.confirmedAt) ||
            match.confirmedAt*1000<=armed || match.confirmedAt*1000>now() || !match.zone ||
            !match.checks?.length || !match.checks.every(check=>check.passed===true)) continue;
        const listing=quoteKey(match.entry), {direction,timeframe,zone}=match;
        const id=JSON.stringify([listing,day,timeframe,direction,zone.type,zone.low,zone.high,match.confirmedAt]);
        const detail={id,listing,symbol:match.entry.symbol,day,timeframe,direction,zone,
          confirmedAt:new Date(match.confirmedAt*1000).toISOString(),price:match.confirmClose,
          observedAt:match.quote?.observedAt || null,source:setupSource(match)};
        insert.run(id,JSON.stringify(detail));
      }
      prune.run();
      scanState=result.status==='partial'?'partial':'ready';
    } catch {
      scanState='unavailable';
    } finally {
      if (!stopped) lastScan=new Date(now()).toISOString();
      active=false;
    }
  }
  const timer=background?setInterval(tick,60000).unref():null;
  if (background) void tick();
  return {read,change,tick,close(){stopped=true;clearInterval(timer);}};
}
