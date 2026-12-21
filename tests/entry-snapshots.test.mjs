import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {entryMonitor} from '../server/entry-snapshots.mjs';
import {reviewEvidence} from '../server/review-evidence.mjs';
import {reviewTrades,reviewHistory,reviewDay,reviewLevels} from './fixtures/session-review.mjs';

test('New workspace and broker entries freeze pre-entry candles once, including split fills',async t=>{
  const db=new DatabaseSync(':memory:'),trades=[],broker=[];
  const store={read:()=>({data:{watchText:'###STOCKS,NASDAQ:AMD',levelText:reviewLevels,journal:{trades}}}),archive:{history:()=>null}};
  const brokerTrades=()=>broker,capture=reviewEvidence(db,store,brokerTrades);
  let calls=0;
  const market={tradeHistory:async()=>{calls++;return {...reviewHistory(),provider:'Fixture'};}};
  const monitor=entryMonitor({store,brokerTrades,market,capture,now:()=>Date.parse(reviewDay+'T16:00Z')});
  t.after(()=>{monitor.close();db.close();});
  trades.push(reviewTrades()[0]);broker.push(reviewTrades()[1]);
  await monitor.check();await monitor.check();
  assert.equal(calls,1);
  const records=capture({status:'unavailable'},'NASDAQ:AMD',reviewDay);
  assert.equal(records.length,2);
  assert.deepEqual(records.map(r=>r.snapshot.bars.length),[27,26]);
  for(const [i,row] of records.entries()){
    assert.ok(row.snapshot.bars.every(([end])=>end*1000<=Date.parse(reviewTrades()[i].entryAt)));
    assert.equal(row.snapshot.provider,'Fixture');
    assert.equal('notes' in row.snapshot,false);
  }
  assert.deepEqual(capture({...reviewHistory(),provider:'Later'},'NASDAQ:AMD',reviewDay),records);
});
