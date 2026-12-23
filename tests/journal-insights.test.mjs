import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {entryMonitor} from '../server/entry-snapshots.mjs';
import {reviewEvidence} from '../server/review-evidence.mjs';
import {archivePremium} from '../server/journal-fills.mjs';
import {fixture} from './fixtures/journal.mjs';
import {reviewTrades,reviewDay,reviewLevels,reviewHistory} from './fixtures/session-review.mjs';
import {reviewKey} from '../src/data/review-stats.mjs';
import {openingLots,reconciliation,closedInMonth,reviewProgress,questions,statementRows} from '../src/data/journal-insights.mjs';
import {optionReplay,testSession,sampleDates,sampleUse,testInstrument} from '../src/data/strategy-test.mjs';
import {defaultRules} from '../src/data/scan-rules.mjs';

test('Group only verified opening executions across partial exits and accounts',()=>{
  const first=fixture({entryExecutionId:'entry',fees:1}),second={...first,id:'partial',exitAt:null,exitPrice:null};
  const lots=openingLots([first,second,{...first,id:'other',account:'Other'},{...first,id:'manual',entryExecutionId:null}]);
  assert.equal(lots.length,3);
  assert.equal(lots[0].remaining,1);
  assert.equal(lots[0].total,2);
  assert.equal(lots[0].net,53);
  assert.equal(reconciliation([first,second]).length,1);
  assert.match(reconciliation([first,{...first,id:'overlap'}])[0].issues.join(' '),/duplicate/);
  assert.match(reconciliation([{...first,reportedPnl:99}])[0].issues.join(' '),/Reported/);
});
test('CFD account currencies stay separate and preserve reported cents and zero',()=>{
  const at=Date.parse('2026-12-10T14:00Z');
  const rows=closedInMonth([{at,result:1234,currency:'EUR'},{at,result:-1234,currency:'EUR'},{at,result:570,currency:'USD'}],'2026-12');
  assert.deepEqual(rows.map(r=>r.reported),[0,5.7]);
});
test('Custom fields, emotion comparisons, zero grades, milestones and exports use reviewed exits only',()=>{
  const t=fixture({fees:1}),other={...t,id:'missing'};
  const entries=[{key:reviewKey(t),value:{emotion:'Calm',grade:'0',extra:JSON.stringify([{label:'Reason',answer:'Wait'}])}}];
  const progress=reviewProgress([t,other],entries,'net');
  assert.equal(progress.completed,1);
  assert.equal(progress.graded,1);
  assert.equal(progress.streak,0);
  assert.equal(progress.emotions[0].score,0);
  assert.equal(progress.emotions[0].pnl,53);
  assert.equal(reviewProgress([t],entries,'net').record,1);
  assert.deepEqual(questions('{}'),[]);
  const [columns,row]=statementRows([t],entries,{details:true,include:false,process:true,clock:'Skopje'});
  assert.equal(columns.length,row.length);
  assert.equal(row[columns.indexOf('Additional fields')],'Reason = Wait');
  assert.equal(row.includes(t.account),false);
  assert.equal(statementRows([t],entries,{status:'open'}).length,1);
});
test('A close posted after entry saves a distinct, immutable exit chart and exact recent premium',async t=>{
  const db=new DatabaseSync(':memory:');
  const [trade]=reviewTrades();
  trade.conId=314;
  const trades=[{...trade,exitAt:null,exitPrice:null}];
  const store={read:()=>({data:{watchText:'###STOCKS,NASDAQ:AMD',levelText:reviewLevels,journal:{trades}}}),archive:{history:()=>null}};
  const capture=reviewEvidence(db,store,()=>[]);
  const fresh=()=>({...reviewHistory(),provider:'Fixture'});
  const history=fresh(),last=history.candles.at(-1);
  for(let i=1;i<=4;i++)history.candles.push({...last,timestamp:last.timestamp+i*120,end:last.end+i*120});
  const market={tradeHistory:async()=>history};
  const monitor=entryMonitor({store,brokerTrades:()=>[],market,capture,now:()=>Date.parse(reviewDay+'T16:00Z')});
  t.after(()=>{monitor.close();db.close();});
  db.exec('CREATE TABLE option_chart_history (contract TEXT,day TEXT,fetched_at INTEGER,bars TEXT)');
  const key=JSON.stringify({symbol:'AMD',expiration:'20261026',strike:trade.strike,right:'C',multiplier:100,conId:314});
  const fill=Date.parse(trade.exitAt)/1000;
  db.prepare('INSERT INTO option_chart_history VALUES(?,?,?,?)').run(key,reviewDay,fill*1000,
    JSON.stringify([[fill-60,2,2,1,3,9],[fill,4,4,3,5,2]]));
  assert.equal(archivePremium(db,{...trade,conId:42},trade.exitAt),null);
  assert.equal(archivePremium(db,trade,trade.exitAt).close,2);
  const [initial]=capture(history,'NASDAQ:AMD',reviewDay);
  assert.equal(initial.exitSnapshot,undefined);
  trades[0]=trade;
  await monitor.check();
  const [closed]=capture({status:'unavailable'},'NASDAQ:AMD',reviewDay);
  assert.equal(closed.exitPremium.close,2);
  assert.deepEqual(closed.snapshot,initial.snapshot);
  assert.ok(closed.exitSnapshot.through>closed.snapshot.through);
  assert.ok(closed.exitSnapshot.bars.every(row=>row[0]<=fill));
  assert.equal('notes' in closed.exitSnapshot,false);
  assert.equal('account' in closed.exitSnapshot,false);
});
test('No-lookahead level selection, chronological holdout and trial contamination',()=>{
  const split=sampleDates('2026-10-22','2026-10-27',2,Date.parse('2026-11-02'));
  assert.deepEqual(split.development,['2026-10-22','2026-10-23']);
  assert.deepEqual(split.holdout,['2026-10-26','2026-10-27']);
  assert.throws(()=>sampleDates('2026-10-22','2026-10-23',2,Date.parse('2026-11-02')));
  assert.equal(sampleUse(split.holdout,[],[{id:0}],true).eligible,true);
  assert.equal(sampleUse(split.holdout,[{key:'sample-a',value:{days:'2026-10-26'}}],[],true).eligible,false);
  assert.equal(sampleUse(split.holdout,[],[{id:1,at:'2026-10-27T00:00Z'}],true).eligible,false);
  const sheet={id:1,date:reviewDay,levelText:reviewLevels,saved:'2026-10-26T12:00Z'};
  const late={...sheet,id:2,saved:'2026-10-26T16:00Z'};
  assert.equal(testInstrument({day:reviewDay,versions:[late,sheet]},reviewDay,'AMD').version,1);
  assert.equal(testInstrument({day:reviewDay,versions:[late]},reviewDay,'AMD'),null);
});
test('Realistic fill caps reject low volume and entry gaps, costs scale by share and per order separately',()=>{
  const start=Date.parse(reviewDay+'T13:30:00Z')/1000;
  const candles=Array.from({length:195},(_,i)=>({start,sessionDate:reviewDay,complete:true,timestamp:start+i*120,end:start+(i+1)*120,volume:500,
    ohlc:i===0?[99,101,98,102]:i===1?[101,100.5,99.5,102]:[101,103,101,104]}));
  const history={candles,timeframe:'2m',status:'ok',observedThrough:start+23400};
  const run=terms=>testSession(history,reviewDay,{sourceDate:reviewDay,zones:[{type:'S',low:99,high:100}]},
    {...defaultRules,ema:false,vwap:false},{spread:.1,fee:.1,slip:.1,quantity:2,...terms});
  assert.equal(run({volumePct:.1}).skipped[0].reason,'Insufficient prior volume');
  assert.equal(run({maxGap:.2}).skipped[0].reason,'Entry gap above limit');
  const result=run({maxBars:1});
  assert.equal(result.fills.length,1);
  assert.equal(result.net,3.2);
  assert.equal(result.fills[0].exitAt,result.at+120);
});
test('Option replay excludes unfinished bars, out-of-hold data, and marks gaps',()=>{
  const trade=reviewTrades()[0],start=Date.parse(reviewDay+'T14:25Z')/1000;
  const candles=[-60,0,120,180,240].map(delta=>({timestamp:start+delta,end:start+delta+60,observedThrough:start+300,
    partial:delta===180,volume:5,ohlc:[1,2,1,2]}));
  const rows=optionReplay({status:'archived',observedThrough:start+300,candles},trade);
  assert.equal(rows.length,2);
  assert.equal(rows[1].gap,true);
});
