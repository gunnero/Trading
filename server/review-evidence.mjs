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
  return function capture(history,listing,day){
    const data=store.read().data;
    const symbol=listing.split(':').at(-1);
    const listings=tradeListings(symbol,readWatchlist(data.watchText));
    if(!listings.some(item=>item.id===listing))return [];
    const trades=[...(data.journal?.trades||[]),...brokerTrades()].filter(trade=>
      trade.symbol===symbol&&marketDay(trade.entryAt)===day);
    const archive=store.archive.history(day);
    const saved=[];
    for(const trade of trades){
      const identity=reviewIdentity(trade,listing);
      const savedCheck=prior.get(identity),chartKey='chart:'+identity;
      const stored=prior.get(chartKey);
      let snapshot=stored&&JSON.parse(stored.data);
      const existing=savedCheck&&JSON.parse(savedCheck.data);
      const valid=history.status==='ok'&&history.symbol===listing&&history.timeframe==='2m';
      const levels=tradeLevelContext(trade,data,archive);
      const review=valid&&(!existing||!snapshot)?reviewTrade(trade,history,levels):null;
      if(!snapshot&&review?.through&&review.reference){
        const bars=history.candles.filter(c=>c.sessionDate===day&&c.complete===true&&c.end<=review.through&&c.ohlc?.length===4&&c.ohlc.every(Number.isFinite))
          .sort((a,b)=>a.end-b.end).slice(-45).map(c=>[c.end,...c.ohlc]);
        snapshot={bars,listing,provider:history.provider,savedAt:new Date().toISOString(),through:review.through,
          reference:review.reference,zone:review.pattern?.zone??null,headline:review.headline,
          levels:levels.message,known:levels.knownAtEntry===true};
        keep.run(chartKey,JSON.stringify(snapshot));
      }
      if(existing||levels.status!=='ok'||!review?.through||!review.reference){
        if(existing||snapshot)saved.push({...existing,identity,snapshot});
        continue;
      }
      const record={identity,listing,rule:'Retest 2 · 2m',provider:history.provider,fetchedAt:history.fetchedAt??null,
        savedAt:new Date().toISOString(),version:levels.version,importedAt:levels.importedAt,known:levels.knownAtEntry,
        zone:review.pattern?.zone??null,breakAt:review.pattern?.breakAt??null,confirmedAt:review.pattern?.confirmedAt??null,
        through:review.through,reference:review.reference,checks:review.checks};
      keep.run(identity,JSON.stringify(record));
      saved.push({...record,snapshot});
    }
    return saved;
  };
}
