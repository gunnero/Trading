import {createHash} from 'node:crypto';
import {deskError as error} from './desk-memory.mjs';
import {validDay,marketDay} from '../src/data/calendar.mjs';
import {isEquityKey} from '../src/data/instruments.mjs';
import {priorReplaySession,replayHistory,replayRetest,reviewZone} from '../src/data/desk-review.mjs';

export function createDeskPractice({db, market, now=Date.now}) {
  db.exec('CREATE TABLE IF NOT EXISTS desk_replay_checkpoints (id TEXT PRIMARY KEY, listing TEXT NOT NULL, updated INTEGER NOT NULL, detail TEXT NOT NULL)');
  const read=db.prepare('SELECT detail FROM desk_replay_checkpoints WHERE listing=? ORDER BY updated DESC, rowid DESC LIMIT 25');
  const save=db.prepare(`INSERT INTO desk_replay_checkpoints VALUES (?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,detail=excluded.detail`);
  function list(listing) {
    if (!isEquityKey(listing)) throw error(400,'Choose a supported chart listing.');
    return read.all(listing).map(row=>JSON.parse(row.detail));
  }
  async function record({listing, day, candleEnd, zone: input, decision, notes},signal) {
    const validZone=input && reviewZone(input);
    const zone=validZone&&{type:validZone.type,low:validZone.low,high:validZone.high};
    if (!isEquityKey(listing) || !validDay(day) || day>marketDay(now()) || !Number.isSafeInteger(candleEnd) ||
        !zone || zone.type==='G' || !['take','wait','skip'].includes(decision) ||
        typeof notes!=='string' || notes.length>500) throw error(400,'Choose a closed replay candle and a decision. Notes can be up to 500 characters.');
    if (!market?.tradeHistory) throw error(503,'Replay history is unavailable.');
    const feed=await market.tradeHistory(listing,'2m',priorReplaySession(day) || day,day);
    const history=replayHistory(feed,listing,day), index=history?.bars.findIndex(bar=>bar.end===candleEnd) ?? -1;
    if (index<0) throw error(409,'That candle could not be verified in the replay history. Reload the session and try again.');
    if (signal?.aborted) return null;
    const replay=replayRetest(zone,day,history,index);
    const id=createHash('sha256').update(JSON.stringify([listing,day,candleEnd,zone])).digest('hex');
    const at=now();
    const value={id,day,candleEnd,zone,decision,notes:notes.trim(),stage:replay.stage,price:replay.quote.price,
      provider:feed.provider,updatedAt:new Date(at).toISOString(),agreement:(decision==='take')===(replay.stage==='confirmed')};
    save.run(id,listing,at,JSON.stringify(value));
    return list(listing);
  }
  return {list,record};
}
