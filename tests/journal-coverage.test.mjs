import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {csvText} from '../src/data/statement.mjs';
import {fixture} from './fixtures/journal.mjs';
import {reviewDay,reviewHistory,reviewLevels,reviewTrades} from './fixtures/session-review.mjs';
import {fillColumns,flexExecutionRows,readExecutions,compareExecutions} from '../src/data/fill-comparison.mjs';
import {positionRuns,cfdAccounts} from '../src/data/journal-insights.mjs';
import {historyWindows,sampleDates,testWindows,testSession} from '../src/data/strategy-test.mjs';
import {defaultRules} from '../src/data/scan-rules.mjs';
import {reviewEvidence} from '../server/review-evidence.mjs';
import {entryMonitor} from '../server/entry-snapshots.mjs';

const [trade]=reviewTrades();
const month=reviewDay.slice(0,7);
const fill=[trade.firm,trade.account,'A',trade.entryAt,trade.symbol,trade.expiration,trade.optionType,trade.strike,
  trade.multiplier,'BUY',3,trade.entryPrice];
const input=rows=>readExecutions(csvText([fillColumns,...rows]));
const stamp=Date.parse(trade.entryAt);

test('Statement checks aggregate split fills, isolate accounts and never guess an execution ID',()=>{
  const trades=[{...trade,id:'one',quantity:1,entryExecutionId:'A',exitExecutionId:'X'},
    {...trade,id:'two',quantity:2,entryExecutionId:'A',exitAt:null},
    {...trade,id:'other',quantity:2,entryExecutionId:'A',account:'Other'}];
  const actual=input([fill]);
  const compare=rows=>compareExecutions(trades,rows,month);
  const {matched,issues}=compare(actual);
  assert.equal(matched,1);
  assert.deepEqual(issues.map(r=>r.row.id),['X']);
  assert.equal(compare([...actual,...actual]).matched,0);
  assert.match(compare([{...actual[0],id:'Q'}]).issues[0].issue,/Statement only/);
  assert.match(compare([{...actual[0],price:5,strike:101}]).issues[0].issue,/Contract differs · Journal price/);
  assert.throws(()=>compare([...actual,{...actual[0],account:'Other'}]),/one firm/);
  assert.throws(()=>compareExecutions(trades,actual,'2026-11'),/Skopje/);
  assert.throws(()=>input([[...fill.slice(0,3),'2026-10-32T15:10:10Z',...fill.slice(4)]]));
  assert.throws(()=>readExecutions('a,b,c'));
  assert.equal(input([['Firm, A',...fill.slice(1)]])[0].firm,'Firm, A');
});

test('Flex XML execution fields use the confirmed report clock and reject ambiguous time',()=>{
  const row={accountId:'A',ibExecID:'id',underlyingSymbol:'AMD',putCall:'C',expiry:'20261026',strike:'100',multiplier:'100',
    tradePrice:'1',quantity:'-2',buySell:'SELL',dateTime:'20261026;100000',currency:'USD',levelOfDetail:'EXECUTION'};
  const [result]=flexExecutionRows([row],'America/New_York');
  assert.equal(result.at,Date.parse('2026-10-26T14:00Z'));
  assert.equal(result.quantity,2);
  assert.throws(()=>flexExecutionRows([{...row,dateTime:'20261101;013000'}],'America/New_York'),/Ambiguous/);
  assert.throws(()=>flexExecutionRows([{...row,currency:'EUR'}],'UTC'));
  assert.throws(()=>flexExecutionRows([row],''));
});

test('Unknown CFD account closes never total together, labels cannot override statement accounts',()=>{
  const base={currency:'USD',result:123,at:stamp};
  const rows=[{...base,reference:'a'},{...base,reference:'b'},{...base,reference:'c',account:'One'}];
  const label=(refs,name)=>({key:'cfd-group-a',value:{references:refs,label:name}});
  assert.equal(cfdAccounts(rows,month,[])[0].reported,null);
  assert.deepEqual(cfdAccounts(rows,month,[label('a,b,c','One')]).map(g=>g.reported),[2.46,1.23]);
  assert.deepEqual(cfdAccounts(rows,month,[label('b','Two'),label('a,b,c','One')]).map(g=>g.account),['One','Two','One']);
});

test('Position runs join overlapping entries and exits without crossing flattened positions, accounts or directions',()=>{
  const row=(id,start,end)=>fixture({...trade,id,entryAt:new Date(stamp+start).toISOString(),exitAt:new Date(stamp+end).toISOString(),fees:1});
  const a=row('a',0,5000),b=row('b',2000,9000),c=row('c',9000,10000);
  const result=positionRuns([b,c,a,{...a,id:'different',account:'Second'},{...b,id:'short',position:'short'}]);
  assert.equal(result.length,4);
  const run=result.find(r=>r.rows.length===2);
  assert.deepEqual(run.events.map(e=>e.remaining),[1,2,1,0]);
  assert.equal(run.fees,2);
  assert.equal(run.net,106);
});

test('Restart recovers pending entry evidence once and skips a stored chart on subsequent boots',async t=>{
  const db=new DatabaseSync(':memory:');
  const store={read:()=>({data:{watchText:'###STOCKS,NASDAQ:AMD',levelText:reviewLevels,
    journal:{trades:[{...trade,exitAt:null,exitPrice:null}]}}}),archive:{history:()=>null}};
  t.after(()=>db.close());
  let calls=0;
  for(let i=0;i<2;i++){
    const capture=reviewEvidence(db,store,()=>[]);
    const monitor=entryMonitor({store,capture,brokerTrades:()=>[],now:()=>stamp+180000,
      market:{tradeHistory:async()=>{calls++;return reviewHistory();}}});
    try{await monitor.check();}finally{monitor.close();}
    assert.ok(capture.hasChart(trade,'NASDAQ:AMD','entry'));
  }
  assert.equal(calls,1);
});

test('Expanded historical runs chunk date ranges without resetting sample identity or inventing missing days',async()=>{
  const split=sampleDates('2026-07-01','2026-12-10',3,Date.parse('2026-12-14'));
  const days=split.development,windows=historyWindows(days);
  assert.ok(windows.length>5);
  assert.deepEqual(windows.flatMap(c=>c.days),days);
  for(const chunk of windows)assert.ok((Date.parse(chunk.to)-Date.parse(chunk.from))/86400000<=30);
  assert.throws(()=>sampleDates('2026-01-01','2026-12-10',1,Date.parse('2026-12-14')));
  const signal=new AbortController().signal;
  const result=await testWindows({days:[reviewDay,'2026-12-10'],symbol:'AMD',listing:'NASDAQ:AMD',selected:[{id:0,rules:defaultRules}],
    signal,terms:{},read:async url=>{
      if(url.includes('2026-12-10'))throw Error();
      if(url.includes('market'))return {...reviewHistory(),symbol:'NYSE:AMD'};
      return {day:reviewDay,versions:[{id:1,date:reviewDay,saved:reviewDay+'T12:00Z',levelText:reviewLevels}]};
    }});
  assert.deepEqual(result.rows.map(r=>r.reason),['No verified 2m history','Level archive unavailable']);
});

test('Concurrent strategy slots permit independent later breaks without changing the first setup',()=>{
  const day='2026-12-10',start=Date.parse(day+'T14:30:00Z')/1000;
  const candle=[[99,101,98,102],[101,100.5,99.5,102],[100.5,101,100.1,101],[101,98,97,102],[98,98.5,97,100]];
  const candles=Array.from({length:195},(_,i)=>({start,sessionDate:day,complete:true,timestamp:start+i*120,end:start+(i+1)*120,
    volume:500,ohlc:candle[i]||[98,98,97,98.5]}));
  const run=slots=>testSession({status:'ok',timeframe:'2m',observedThrough:start+23400,candles},day,
    {sourceDate:day,zones:[{type:'S',low:99,high:100}]},{...defaultRules,ema:false,vwap:false},
    {fee:0,slip:0,spread:0,maxBars:10,slots});
  assert.equal(run(1).fills.length,1);
  assert.equal(run(2).fills.length,2);
  assert.deepEqual(run(1).fills[0],run(2).fills[0]);
  assert.equal(run(6).reason,'Check fill limits');
});
