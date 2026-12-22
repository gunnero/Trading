import {dirname} from 'node:path';
import {readScanRules} from './scan-rules.mjs';
import {ruleDefaults} from '../src/data/scan-rules.mjs';
import {setupLoss} from './setup-loss.mjs';
import {createStrategyLog,setupIdentity} from './strategy-log.mjs';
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

export function createDeskAlerts({db, workspace, market, feeds, archive, now=Date.now, background=false, scan=deskSetups}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_alert_settings (id INTEGER PRIMARY KEY CHECK(id=1), armed INTEGER, observed INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO desk_alert_settings (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS desk_setup_alerts (id TEXT PRIMARY KEY, detail TEXT NOT NULL)`);
  const strategy=createStrategyLog(db,now);
  const directory=db.location?.();
  const latest=async()=>directory?(await readScanRules(dirname(directory))).at(-1)||ruleDefaults:ruleDefaults;
  let coverage=null,calendar=null;
  async function releases(day,at){
    if(!feeds)return null;
    if(calendar?.day===day&&at-calendar.at<600000)return calendar.value;
    let value=null;
    try{value=await feeds.get('calendar',{from:day,to:day});}catch{/* Keep signals independent of calendar outages. */}
    calendar={day,at,value};
    return value;
  }
  const config=db.prepare('SELECT armed,observed FROM desk_alert_settings WHERE id=1');
  const set=db.prepare('UPDATE desk_alert_settings SET armed=? WHERE id=1');
  const show=db.prepare('SELECT rowid,detail FROM desk_setup_alerts ORDER BY rowid DESC LIMIT 50');
  const recent=db.prepare('SELECT detail FROM desk_setup_alerts ORDER BY rowid DESC LIMIT 250');
  const count=db.prepare('SELECT COUNT(*) AS unread FROM desk_setup_alerts WHERE rowid>?');
  const insert=db.prepare('INSERT OR IGNORE INTO desk_setup_alerts VALUES (?,?)');
  const priorAlert=db.prepare('SELECT 1 FROM desk_setup_alerts WHERE id=?');
  const prune=db.prepare('DELETE FROM desk_setup_alerts WHERE rowid < (SELECT rowid FROM desk_setup_alerts ORDER BY rowid DESC LIMIT 1 OFFSET 249)');
  const seen=db.prepare('UPDATE desk_alert_settings SET observed=MAX(observed,?) WHERE id=1');
  let active=false, stopped=false, lastScan=null, scanState='idle';
  function read() {
    const {armed,observed}=config.get();
    return {enabled:armed!==null,lastScan,coverage,scanState:armed===null?'idle':scanState,unread:count.get(observed).unread,
      alerts:show.all().map(({rowid,detail})=>({...JSON.parse(detail),sequence:rowid,unread:rowid>observed}))};
  }
  function change(input) {
    if (input.action==='seen' && Number.isSafeInteger(input.through) && input.through>=0) {
      seen.run(Math.min(input.through,show.all()[0]?.rowid || 0));
    } else if (input.action==='enable' || input.action==='disable') {
      const {armed}=config.get();
      if (input.action==='disable') {set.run(null);coverage=null;lastScan=null;scanState='idle';}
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
      const version=archive?.latest(day);
      const ruleVersion=await latest();
      const {rules}=ruleVersion;
      const threshold=Math.max(armed,ruleVersion.at?Date.parse(ruleVersion.at):0);
      const [result,calendar]=await Promise.all([scan({market,watchlist,sheet,symbols,interval,day,at,ruleVersion,time:value=>new Date(value).toISOString()}),releases(day,at)]);
      const current=await latest();
      if (stopped || config.get().armed!==armed) return;
      if (current.id!==ruleVersion.id){coverage=null;scanState='idle';return;}
      if (marketSession(now()).state!=='open') {scanState='closed';return;}
      if (configuration(workspace())!==configuration(data)||archive?.latest(day)?.id!==version?.id) {scanState='idle';return;}
      coverage=result.coverage||null;
      const captured=now();
      db.exec('SAVEPOINT strategy_scan');
      try {
        strategy.advance(day,result.histories,captured);
        strategy.noteCoverage(coverage,captured);
        for(const row of recent.all()){
          const prior=JSON.parse(row.detail);
          if(prior.lostAt||prior.day!==day||Date.parse(prior.confirmedAt)<=armed||prior.version!==(version?.id??null))continue;
          const id='loss-'+prior.id;
          if(priorAlert.get(id))continue;
          const loss=setupLoss(prior,result.histories?.get(prior.listing),captured);
          if(loss)insert.run(id,JSON.stringify({...prior,...loss,id,originalId:prior.id}));
        }
        const candidates=result.patterns||result.confirmed||[];
        for(const match of candidates.toSorted((a,b)=>a.confirmedAt-b.confirmedAt||quoteKey(a.entry).localeCompare(quoteKey(b.entry)))){
          if(!['confirmed','indicator-conflict'].includes(match.stage??'confirmed')||
             match.sessionDate!==day||!Number.isFinite(match.confirmedAt)||match.levelDate!==day||!match.zone||!(match.confirmedAt*1000>threshold)||
             match.confirmedAt*1000>captured||!Array.isArray(match.checks)||(!match.checks.length&&(rules.ema||rules.vwap))||match.checks.some(check=>typeof check.passed!=='boolean'))continue;
          const listing=quoteKey(match.entry), {direction,timeframe,zone}=match;
          const history=result.histories?.get(listing);
          if(history&&!strategy.record({match,history,at:captured,sheet,version,calendar,ruleVersion}))continue;
          if(match.stage==='indicator-conflict'||!match.checks.every(check=>check.passed))continue;
          // Previous releases keyed alerts by the retest close.
          const legacy=JSON.stringify([listing,day,timeframe,direction,zone.type,zone.low,zone.high,match.confirmedAt]);
          if(priorAlert.get(legacy))continue;
          const id=setupIdentity(match);
          const detail={id,captured,ruleVersion,version:version?.id??null,breakAt:match.breakAt,listing,symbol:match.entry.symbol,day,timeframe,direction,zone,
            confirmedAt:new Date(match.confirmedAt*1000).toISOString(),price:match.confirmClose,
            observedAt:match.quote?.observedAt || null,source:setupSource(match)};
          insert.run(id,JSON.stringify(detail));
        }
        prune.run();
        db.exec('RELEASE strategy_scan');
      } catch(err) {
        db.exec('ROLLBACK TO strategy_scan; RELEASE strategy_scan');
        throw err;
      }
      scanState=coverage?.eligible===0?'empty':result.status==='partial'?'partial':'ready';
    } catch {
      if(stopped||config.get().armed!==armed)return;
      coverage=null;
      scanState='unavailable';
    } finally {
      if (!stopped && config.get().armed===armed) lastScan=new Date(now()).toISOString();
      active=false;
    }
  }
  const timer=background?setInterval(tick,60000).unref():null;
  if (background) void tick();
  return {read,change,tick,strategy,close(){stopped=true;clearInterval(timer);}};
}
