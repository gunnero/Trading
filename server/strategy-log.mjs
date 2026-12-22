import {ruleLabel,ruleDefaults} from '../src/data/scan-rules.mjs';
import {createHash} from 'node:crypto';
import {marketDay} from '../src/data/calendar.mjs';
import {tradingDay} from '../src/data/market-session.mjs';
import {macroReleases} from '../src/data/event-playbook.mjs';
import {quoteKey} from '../src/data/quotes.mjs';
import {setupSource} from '../src/data/retests.mjs';
import {deskError} from './desk-memory.mjs';

const defaults={enabled:false,capital:1000,risk:20,daily:3,slippage:5,fee:0};
const steps={'2m':120,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400};
const money=n=>Math.round(n*100)/100;
const stamp=ms=>new Date(ms).toISOString();
const positive=n=>Number.isFinite(n)&&n>0;
export function setupIdentity(match){
  const {sessionDate,timeframe,direction,zone,breakAt,confirmedAt}=match;
  return createHash('sha256').update(JSON.stringify([quoteKey(match.entry),sessionDate,timeframe,
    direction,zone.type,zone.low,zone.high,breakAt??confirmedAt])).digest('hex');
}

function validate(input){
  if(typeof input?.enabled!=='boolean')throw deskError(400,'Choose whether to run paper simulations.');
  const {enabled,capital,risk,daily,slippage,fee}=input;
  if(![capital,risk,daily,slippage,fee].every(Number.isFinite)||capital<1||capital>1000000||
      risk<0.01||risk>capital||!Number.isInteger(daily)||daily<1||daily>100||slippage<0||slippage>500||fee<0||fee>100){
    throw deskError(400,'Check the simulation limits. Risk must be positive and within the position budget.');
  }
  return {enabled,capital,risk,daily,slippage,fee};
}

export function releaseContext(feed,day,ms){
  if(feed?.status!=='ok'||!Array.isArray(feed.data?.events))return 'Calendar unavailable';
  const events=macroReleases(feed.data.events,day,day);
  const timed=events.filter(event=>!event.estimated&&event.at!==null)
    .sort((a,b)=>Math.abs(a.at-ms)-Math.abs(b.at-ms))[0];
  if(!timed)return events.length?'Release time uncertain':feed.data.partialCoverage?'Partial calendar':'No CPI/FOMC listed';
  const minutes=(ms-timed.at)/60000;
  return timed.label+' · '+(minutes<0?'before':minutes<=30?'first 30 min':'later');
}

// Signals only use information already observed. Execution is modeled from the
// next full bar, never the signal bar or the bar already open at observation.
export function settle(row,history,now){
  if(row.outcome||!history||history.status!=='ok'||history.provider!==row.provider||
    history.symbol!==row.listing||history.timeframe!==row.frame||history.quote?.sessionDate!==row.day)return null;
  const bars=history.bars.filter(bar=>bar.sessionDate===row.day&&bar.timestamp>=row.start&&bar.closed&&
    bar.end<=history.through&&bar.end*1000<=now).slice(0,3);
  if(bars.length!==3||bars.some((bar,i)=>bar.timestamp!==row.start+i*row.step||bar.end!==bar.timestamp+row.step||
    ![bar.open,bar.close,bar.high,bar.low].every(positive)||
    bar.low>Math.min(bar.open,bar.close)||bar.high<Math.max(bar.open,bar.close)))return null;
  const side=row.direction==='bullish'?1:-1;
  const open=bars[0].open, close=bars[2].close;
  const result={status:'measured',open,close,at:bars[2].end,move:side*(close/open-1)*100,
    bars:bars.map(({timestamp,end,open,high,low,close})=>({timestamp,end,open,high,low,close}))};
  const settings=row.paper;
  if(!settings)return result;
  const slip=settings.slippage/10000;
  const entry=open*(1+side*slip);
  const stop=side===1?row.zone.low:row.zone.high;
  const unitRisk=side*(entry-stop*(1-side*slip));
  const shares=Math.floor(Math.min(settings.capital/entry,(settings.risk-2*settings.fee)/unitRisk));
  if(side*(open-stop)<=0||!(unitRisk>0)||!Number.isSafeInteger(shares)||shares<1){
    return {...result,simulation:{status:'skipped',reason:'Opening gap or risk limit'}};
  }
  const hit=bars.find(bar=>side===1?bar.low<=stop:bar.high>=stop);
  const raw=hit?(side===1?Math.min(hit.open,stop):Math.max(hit.open,stop)):close;
  const exit=raw*(1-side*slip);
  result.simulation={status:'closed',shares,entry,exit,stop,reason:hit?'Zone stop':'Three bars',
    exitBarEnd:hit?.end??bars[2].end,fees:money(settings.fee*2),
    slippage:money((open+raw)*slip*shares),gross:money(side*(raw-open)*shares),
    net:money(side*(exit-entry)*shares-2*settings.fee)};
  return result;
}

export function createStrategyLog(db,now=Date.now){
  db.exec(`CREATE TABLE IF NOT EXISTS strategy_observations(
    id TEXT PRIMARY KEY,day TEXT NOT NULL,details TEXT NOT NULL,outcome TEXT,
    decision TEXT,comment TEXT,decided TEXT,sim INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS strategy_days ON strategy_observations(day,sim);
    CREATE TABLE IF NOT EXISTS strategy_settings(id INTEGER PRIMARY KEY CHECK(id=1),settings TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS strategy_coverage(day TEXT PRIMARY KEY,detail TEXT NOT NULL)`);
  const settings=()=>JSON.parse(db.prepare('SELECT settings FROM strategy_settings WHERE id=1').get()?.settings||'null')||defaults;
  const insert=db.prepare('INSERT OR IGNORE INTO strategy_observations(id,day,details,outcome,sim) VALUES(?,?,?,?,?)');
  const prior=db.prepare('SELECT details FROM strategy_observations WHERE id=?');
  const qualify=db.prepare('UPDATE strategy_observations SET details=?,outcome=?,sim=? WHERE id=?');
  const pending=db.prepare('SELECT id,details FROM strategy_observations WHERE day=? AND outcome IS NULL');
  const finish=db.prepare('UPDATE strategy_observations SET outcome=? WHERE id=? AND outcome IS NULL');
  const dayCount=db.prepare('SELECT COUNT(*) AS n FROM strategy_observations WHERE day=? AND sim=1');
  const previous=db.prepare('SELECT detail FROM strategy_coverage WHERE day=?');
  function record({match,history,at,sheet,version,calendar,ruleVersion=ruleDefaults}){
    const {entry,timeframe:frame,zone,sessionDate:day,breakAt,confirmedAt,direction,checks,provider}=match;
    const step=steps[frame],session=tradingDay(day);
    if(!step||session.kind!=='session'||!history||!Number.isFinite(breakAt)||!positive(match.confirmClose))return false;
    const open=Date.parse(session.open)/1000;
    const start=open+(Math.floor((at/1000-open)/step)+1)*step;
    // The regular-session monitor stops at the close, so a final bar ending
    // exactly at the bell cannot be verified by the next open-session scan.
    const completeWindow=start+3*step<Date.parse(session.close)/1000;
    const snapshot=end=>{
      const bar=history.bars.find(b=>b.end===end&&b.closed&&b.sessionDate===day);
      if(!bar)return null;
      const {timestamp,open,high,low,close,volume,indicators}=bar;
      return {timestamp,end,open,high,low,close,volume,indicators};
    };
    const qualified=match.stage==='confirmed';
    if(!qualified&&match.evidence?.candleStage!=='confirmed')return false;
    const existing=prior.get(setupIdentity(match));
    const first=existing&&JSON.parse(existing.details);
    if(first&&(!qualified||first.qualified))return false;
    const config=settings();
    const simulate=completeWindow&&qualified&&config.enabled&&confirmedAt*1000>config.since;
    const limited=simulate&&dayCount.get(day).n>=config.daily;
    const row={id:setupIdentity(match),listing:quoteKey(entry),symbol:entry.symbol,frame,day,zone,direction,
      breakAt,confirmedAt,qualified,checks,provider,source:setupSource(match),captured:stamp(at),
      quote:match.quote?.price,observed:match.quote?.observedAt,coverage:match.coverage,
      breakout:snapshot(breakAt),confirmation:snapshot(confirmedAt),latest:snapshot(match.through),
      sheet:version,sourceFrame:sheet.instruments[entry.symbol]?.timeframe,ruleVersion,rule:ruleLabel(ruleVersion),
      event:releaseContext(calendar,day,confirmedAt*1000),start,step,
      paper:simulate&&!limited?config:null,limited};
    if(!row.breakout||!row.confirmation||!row.latest)return false;
    const outcome=completeWindow?null:JSON.stringify({status:'Too close to session end'});
    // A quote can realign before the original confirmation expires. Retain
    // evidence of the conflict but start measurement at first qualification.
    if(first){
      row.initialConflict=first;
      return !!qualify.run(JSON.stringify(row),outcome,Number(!!row.paper),row.id).changes;
    }
    return !!insert.run(row.id,day,JSON.stringify(row),outcome,Number(!!row.paper)).changes;
  }
  function advance(day,histories,at){
    for(const record of pending.all(day)){
      const row=JSON.parse(record.details);
      const outcome=settle(row,histories?.get(row.listing),at);
      if(outcome)finish.run(JSON.stringify(outcome),record.id);
    }
  }
  function noteCoverage(coverage,at){
    if(!coverage)return;
    const old=JSON.parse(previous.get(coverage.day)?.detail||'{}');
    const value={...coverage,at:stamp(at),scans:(old.scans||0)+1,gaps:(old.gaps||0)+Number(!coverage.usable||coverage.unavailable>0)};
    db.prepare('INSERT OR REPLACE INTO strategy_coverage VALUES(?,?)').run(coverage.day,JSON.stringify(value));
  }
  function read(){
    const at=now(),today=marketDay(at);
    const rows=db.prepare('SELECT * FROM strategy_observations ORDER BY rowid DESC LIMIT 1001').all();
    const coverage=db.prepare('SELECT detail FROM strategy_coverage ORDER BY day DESC LIMIT 30').all().map(row=>JSON.parse(row.detail));
    return {settings:settings(),coverage,truncated:rows.length>1000,rows:rows.slice(0,1000).map(record=>{
      const row=JSON.parse(record.details);
      const ended=row.day<today||at>=Date.parse(tradingDay(row.day).close);
      const outcome=record.outcome?JSON.parse(record.outcome):{status:ended?'Missing follow-up bars':'Awaiting three bars'};
      return {...row,outcome,decision:record.decision,comment:record.comment,decided:record.decided};
    })};
  }
  function change(input){
    if(input.action==='settings'){
      const value=validate(input.settings);
      if(value.enabled&&input.confirmed!==true)throw deskError(400,'Confirm the paper simulation limits.');
      db.prepare('INSERT OR REPLACE INTO strategy_settings VALUES(1,?)').run(JSON.stringify({...value,since:value.enabled?now():null}));
    }else if(input.action==='decision'){
      if(typeof input.id!=='string'||!['take','skip','wait',null].includes(input.decision)||typeof input.comment!=='string'||input.comment.length>500)
        throw deskError(400,'Choose a decision and a note up to 500 characters.');
      const result=db.prepare('UPDATE strategy_observations SET decision=?,comment=?,decided=? WHERE id=? AND decided IS ?')
        .run(input.decision,input.comment.trim(),stamp(now()),input.id,input.previous??null);
      if(!result.changes)throw deskError(409,'This decision changed. Reload the strategy history.');
    }else throw deskError(400,'Unknown strategy action.');
    return read();
  }
  return {read,change,record,advance,noteCoverage};
}
