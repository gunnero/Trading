import {fillEvidence,fillKey} from './journal-fills.mjs';
import {dirname} from 'node:path';
import {entryRules} from './scan-rules.mjs';
import {ruleDefaults,versionAt} from '../src/data/scan-rules.mjs';
import {marketDay} from '../src/data/calendar.mjs';
import {reviewTrade,tradeLevelContext,reviewIdentity} from '../src/data/journal-review.mjs';
import {tradeListings} from '../src/data/journal-chart.mjs';
import {readWatchlist} from '../src/data/watchlist.mjs';

// Cache only derived checks for saved trades. No notes, account names,
// credentials or client-supplied grades are accepted here.
export function reviewEvidence(db,store,brokerTrades){
  db.exec(`CREATE TABLE IF NOT EXISTS entry_evidence (
    identity TEXT PRIMARY KEY, data TEXT NOT NULL
  )`);
  const keep=db.prepare('INSERT OR IGNORE INTO entry_evidence VALUES(?,?)');
  const prior=db.prepare('SELECT data FROM entry_evidence WHERE identity=?');
  const readFills=fillEvidence(db,store,prior,keep);
  function capture(history,listing,day,{includeExits=false}={}){
    const data=store.read().data;
    const symbol=listing.split(':').at(-1);
    const listings=tradeListings(symbol,readWatchlist(data.watchText));
    if(!listings.some(item=>item.id===listing))return [];
    const trades=[...(data.journal?.trades||[]),...brokerTrades()].filter(trade=>
      trade.symbol===symbol&&(marketDay(trade.entryAt)===day||includeExits&&trade.exitAt&&marketDay(trade.exitAt)===day));
    const archive=store.archive.history(day);
    const saved=[];
    let versions;
    const savedRules=trade=>{
      versions??=entryRules(store.filename&&dirname(store.filename));
      return versionAt(versions,trade.entryAt)||ruleDefaults;
    };
    for(const trade of trades){
      const identity=reviewIdentity(trade,listing);
      const savedCheck=prior.get(identity),chartKey='chart:'+identity;
      const stored=prior.get(chartKey);
      let snapshot=stored&&JSON.parse(stored.data);
      const existing=savedCheck&&JSON.parse(savedCheck.data);
      // Keep the exact settings even if an imported fill has no candles yet.
      // Previously captured grades used built-in defaults irrespective of the
      // Overview editor. Never attach a later rule profile to those checks.
      const ruleKey='rules:'+identity;
      const storedRules=prior.get(ruleKey);
      const ruleVersion=existing?.ruleVersion||snapshot?.ruleVersion||
        (storedRules?JSON.parse(storedRules.data):existing||snapshot?ruleDefaults:savedRules(trade));
      if(!storedRules&&!existing&&!snapshot&&ruleVersion.id&&Date.parse(trade.entryAt)<=Date.now())
        keep.run(ruleKey,JSON.stringify(ruleVersion));
      const extra=readFills(trade,listing,history,data,ruleVersion);
      if(marketDay(trade.entryAt)!==day){
        if(extra.exitSnapshot)saved.push({identity,...extra});
        continue;
      }
      const valid=history.status==='ok'&&history.symbol===listing&&history.timeframe==='2m';
      const levels=tradeLevelContext(trade,data,archive);
      const review=valid&&(!existing||!snapshot)?reviewTrade(trade,history,levels,ruleVersion):null;
      if(!snapshot&&review?.through&&review.reference){
        const bars=history.candles.filter(c=>c.sessionDate===day&&c.complete===true&&!c.partial&&c.end<=review.through&&c.ohlc?.length===4&&c.ohlc.every(Number.isFinite))
          .sort((a,b)=>a.end-b.end).slice(-45).map(c=>[c.end,...c.ohlc]);
        snapshot={bars,listing,ruleVersion,provider:history.provider,savedAt:new Date().toISOString(),through:review.through,
          reference:review.reference,zone:review.pattern?.zone??null,headline:review.headline,
          levels:levels.message,known:levels.knownAtEntry===true};
        keep.run(chartKey,JSON.stringify(snapshot));
      }
      if(existing||levels.status!=='ok'||!review?.through||!review.reference){
        if(existing||snapshot||ruleVersion.id||Object.keys(extra).length)saved.push({...existing,identity,snapshot,ruleVersion,...extra});
        continue;
      }
      const record={identity,listing,ruleVersion,rule:ruleVersion.id?'Rules v'+ruleVersion.id+' · 2m':'Desk defaults · 2m',provider:history.provider,fetchedAt:history.fetchedAt??null,
        savedAt:new Date().toISOString(),version:levels.version,importedAt:levels.importedAt,known:levels.knownAtEntry,
        zone:review.pattern?.zone??null,breakAt:review.pattern?.breakAt??null,confirmedAt:review.pattern?.confirmedAt??null,
        through:review.through,reference:review.reference,checks:review.checks};
      keep.run(identity,JSON.stringify(record));
      saved.push({...record,snapshot,...extra});
    }
    return saved;
  };
  const exists=db.prepare('SELECT 1 FROM entry_evidence WHERE identity=?');
  capture.hasChart=(trade,listing,side)=>!!exists.get(side==='entry'?
    'chart:'+reviewIdentity(trade,listing):'exit:'+fillKey(trade,listing,side));
  return capture;
}
