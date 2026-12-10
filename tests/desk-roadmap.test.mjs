import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createDeskFilings,secFilingLinks} from '../server/desk-filings.mjs';
import {createDeskPractice} from '../server/desk-practice.mjs';
import {createDeskAlerts} from '../server/desk-alerts.mjs';
import {tradingDay} from '../src/data/market-session.mjs';

const day='2026-12-09',ticker='TSLA',cik=1318605;
const issuer={cik:String(cik),tickers:[ticker],filings:{recent:{
  form:['10-Q','10-K/A','10-K','8-K','10-Q'],
  filingDate:['2026-12-22','2026-05-02','2026-02-01','2026-11-01','2026-10-17'],
  reportDate:['2026-09-30','2025-12-31','2025-12-31','2026-11-01','2026-09-30'],
  accessionNumber:['0001318605-26-000005','0001318605-26-000003','0001318605-26-000002','0001318605-26-000004','0001318605-26-000006'],
  primaryDocument:['future.htm','amendment.htm','annual.htm','bad/location.htm','quarter.htm'],
}}};

test('SEC filings match the verified issuer, retain the original annual report and mark its amendment',async()=>{
  const calls=[];
  const service=createDeskFilings({now:()=>Date.parse(day),fetcher:async(url,options)=>{
    calls.push(url);
    assert.equal(options.redirect,'error');
    assert.ok(options.headers['User-Agent']);
    return Response.json(url.startsWith('https://www.sec.gov/files/')?{0:{ticker,cik_str:cik}}:issuer);
  }});
  const first=await service.get(ticker,day), second=await service.get(ticker,day);
  assert.equal(first.status,'ok');
  assert.deepEqual(first.rows.map(row=>row.title),['Annual report · 10-K','Annual report · 10-K/A','Quarterly report · 10-Q']);
  assert.equal(first.rows[0].href,'https://www.sec.gov/Archives/edgar/data/1318605/000131860526000002/annual.htm');
  assert.deepEqual(first,second);
  assert.equal(calls.length,2);
  assert.throws(()=>secFilingLinks(issuer,cik,'SPY',day),/identity/);
});

const session=Date.parse(tradingDay(day).open)/1000;
const zone={type:'S',low:100,high:101};
const history={symbol:'QQQ',timeframe:'2m',provider:'Fixture',status:'ok',observedThrough:session+360,
  candles:[[100.6,100.8,100.3,101.2],[100.8,101.08,100.5,101.2],[101.08,101.2,100.98,101.28]].map((ohlc,i)=>
    ({ohlc,date:day,sessionDate:day,timestamp:session+i*120,end:session+(i+1)*120,complete:true})),
  indicators:{series:{ema9:[100.7,100.8,100.9],ema21:[100.4,100.5,100.6],vwap:[100.4,100.6,100.7]}}};

test('replay checkpoints recompute DESK’s stage at the saved candle and replace only the matching comparison',async()=>{
  const db=new DatabaseSync(':memory:');
  try {
    const practice=createDeskPractice({db,market:{tradeHistory:async()=>history},now:()=>Date.parse('2026-12-10T16:00Z')});
    const input={listing:'QQQ',zone,day,candleEnd:session+240,notes:'Still monitoring.',decision:'take'};
    const [first]=await practice.record(input);
    assert.equal(first.stage,'waiting-retest');
    assert.equal(first.agreement,false);
    const [revised]=await practice.record({...input,decision:'wait'});
    assert.equal(revised.id,first.id);
    assert.equal(revised.agreement,true);
    const next=await practice.record({...input,candleEnd:session+360});
    assert.equal(next.find(item=>item.candleEnd===session+360).stage,'confirmed');
    assert.equal(practice.list('SPY').length,0);
    await assert.rejects(()=>practice.record({...input,candleEnd:session+480}),{status:409});
  } finally {db.close();}
});

test('setup monitor ignores old confirmations, deduplicates a confirmed retest, persists read state and honors pause',async()=>{
  const db=new DatabaseSync(':memory:');
  let now=(session+180)*1000;
  let calls=0;
  const confirmed={entry:{symbol:'QQQ',id:'NASDAQ:QQQ'},sessionDate:day,levelDate:day,
    confirmedAt:session+240,timeframe:'2m',direction:'bullish',zone,confirmClose:101.1,checks:[{passed:true},{passed:true}]};
  const alerts=createDeskAlerts({db,now:()=>now,market:{setupHistory:()=>{}},
    workspace:()=>({watchText:'###FUND,NASDAQ:QQQ',levelText:`LVLS ${day}\nQQQ|Daily|S 101-100`}),
    scan:async()=>{
      calls++;
      return {status:'ok',confirmed:[{...confirmed,confirmedAt:session+120},confirmed]};
    }});
  try {
    assert.equal(alerts.read().enabled,false);
    await alerts.tick();
    assert.equal(calls,0);
    alerts.change({action:'enable'});
    await alerts.tick();
    assert.equal(alerts.read().alerts.length,0);
    now=(session+250)*1000;
    await alerts.tick();
    await alerts.tick();
    const feed=alerts.read();
    assert.equal(feed.alerts.length,1);
    assert.equal(feed.unread,1);
    alerts.change({action:'seen',through:feed.alerts[0].sequence});
    assert.equal(alerts.read().unread,0);
    alerts.change({action:'disable'});
    await alerts.tick();
    assert.equal(calls,3);
    assert.equal(alerts.read().alerts.length,1);
  } finally {alerts.close();db.close();}
});
