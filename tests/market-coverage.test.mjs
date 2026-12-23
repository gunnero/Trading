import test from 'node:test';
import assert from 'node:assert/strict';
import {parseYahoo,resolveSymbol,supportsChart,quoteIsOld} from '../server/market-data.mjs';
import {worldMarkets,boardProfile,announcementClock,eventWindow,matchedSeries,appendBreadth} from '../src/data/market-dashboard.mjs';
import {newsGroups,personalizedNews} from '../src/data/news-review.mjs';
import {heatGroups,membershipChanges} from '../src/data/watch-boards.mjs';
import {accountSummary,volatilityRange,alignedHistory,portfolioOverlap,fundDisclosure,dividendProjection,groupResults} from '../src/data/account-review.mjs';

test('world quotes guard exact currency, type, exchange zone and source dates independently of US hours',()=>{
  const now=Date.parse('2026-12-14T01:30:00Z');
  for(const [key,m] of Object.entries(worldMarkets)){
    const asset=resolveSymbol(key);
    const meta={symbol:m.symbol,currency:m.currency,exchangeTimezoneName:m.zone,instrumentType:m.fx?'CURRENCY':'INDEX',
      regularMarketPrice:105,previousClose:100,regularMarketTime:now/1000};
    const parse=patch=>parseYahoo({chart:{result:[{meta:{...meta,...patch}}]}},asset,now);
    const quote=parse({});
    assert.equal(quote.changePercent,5);
    assert.equal(quote.sessionDate,'2026-12-14');
    assert.equal(quoteIsOld(quote,now+86401000),true);
    for(const invalid of [{symbol:'SPY'},{instrumentType:'EQUITY'},{currency:'ZZZ'},...(m.fx?[]:[{exchangeTimezoneName:'UTC'}])])
      assert.throws(()=>parse(invalid));
  }
  assert.equal(supportsChart('VXN','D'),true);
});

test('a comparison layout must use the supported panels, distinct series and an allowed return window',()=>{
  const profile={name:'Daily',pins:['VXN'],compare:['VXN','SPY'],panels:['History','World'],period:20};
  const read=v=>boardProfile(v,profile.compare,profile.compare,profile.panels);
  assert.deepEqual(read(profile),profile);
  for(const invalid of [{pins:['OTHER']},{compare:['SPY','SPY']},{panels:['World']},{period:5}])assert.equal(read({...profile,...invalid}),null);
});
test('premarket reminders use the very start of the NY report date including DST',()=>{
  const at=(date,window)=>new Date(announcementClock({date,window}).reference).toISOString();
  assert.equal(at('2026-12-14','before'),'2026-12-14T05:00:00.000Z');
  assert.equal(at('2026-07-15','unknown'),'2026-07-15T04:00:00.000Z');
  assert.equal(at('2026-11-27','after'),'2026-11-27T18:00:00.000Z');
  assert.equal(at('2026-12-14','during'),'2026-12-14T14:30:00.000Z');
});
test('event reactions require complete contiguous five-minute intervals and matched sentiment dates',()=>{
  const start=Date.parse('2026-12-14T15:00Z');
  const candles=Array.from({length:7},(_,i)=>({complete:true,partial:false,sessionDate:'2026-12-14',ohlc:[100,100+i],
    timestamp:start/1000+300*(i-1),end:start/1000+300*i}));
  assert.equal(Math.round(eventWindow(candles,start,30)),6);
  assert.equal(eventWindow(candles,start+60000,5),null);
  candles[3].complete=false;
  assert.equal(eventWindow(candles,start,15),null);
  assert.equal(eventWindow(candles.filter((_,i)=>i!==3),start,30),null);
  const p={date:'2026-12-14',score:25},r={values:new Map([[p.date,{close:11}]])};
  assert.deepEqual(matchedSeries([p,{date:'2026-12-13',score:27}],{VIX:r,QQQ:r},['VIX','QQQ']),[p]);
});
test('participation samples replace readings in the same minute and reset on session change',()=>{
  const first={day:'2026-12-14',last:60000,up:1,used:2};
  const rows=appendBreadth([first],{...first,last:61000,up:2});
  assert.equal(rows.length,1);
  assert.equal(rows[0].up,2);
  assert.equal(appendBreadth(rows,{...first,last:121000,day:'2026-12-15'}).length,1);
});
test('watchlist means use covered records including zero and memberships compare exact exchange listings',()=>{
  const row={group:'Fund',sector:'ETF',move:2,result:{status:'ok'},quote:{sessionDate:'2026-12-14'}};
  const groups=heatGroups([row,{...row,move:0},{...row,result:{status:'stale'},move:9}],'group');
  assert.equal(groups[0].mean,1);
  assert.equal(groups[0].covered,2);
  assert.deepEqual(membershipChanges(['A:XYZ'],['B:XYZ']),{added:['B:XYZ'],removed:['A:XYZ']});
  assert.equal(membershipChanges(null,[]),null);
});

test('near duplicates retain sources, different numbers, reversals and companies are kept separate',()=>{
  const story={title:'Nvidia shares jump as AI chip revenue rises 12% in third quarter',url:'a',publishedAt:'2026-12-14T15:01Z'};
  const rows=newsGroups([story,{...story,title:'Nvidia stock jump after third quarter AI chip revenue climbs 12%',url:'b',publisher:'Second'},
    {...story,title:story.title.replace('12','17'),url:'c'},{...story,title:story.title.replace('rises','falls'),url:'d'},
    {...story,title:story.title.replace('Nvidia','Intel'),url:'e'}]);
  assert.equal(rows.length,4);
  assert.equal(rows[0].also[0].publisher,'Second');
  const ranked=personalizedNews([...rows,{title:'SPY swings',also:[]}],[{symbol:'NVDA',name:'Nvidia Corp',kind:'Holding'},{symbol:'SPY',kind:'Active'}]);
  assert.deepEqual(ranked[0].matches,['SPY']);
  assert.ok(ranked[1].reasons.includes('Holding'));
  assert.equal(ranked.at(-1).rank,0);
});

const security={isin:'US0378331005',ticker:'AAPL_US_EQ',name:'Apple',instrumentCurrency:'USD',quantity:1,value:100};
const fund={isin:'US78462F1030',ticker:'SPY',instrumentCurrency:'USD',quantity:1,value:600};
const snapshot={accountValue:1000,investmentsValue:700,cash:300,currency:'USD',holdings:[security,fund]};
const account={id:'a',personId:'owner',snapshot};
test('portfolio overview, parallel volatility shocks, contribution totals and separate FX coverage',()=>{
  const info=accountSummary(snapshot);
  assert.equal(info.weight,60);
  assert.equal(accountSummary({...snapshot,cash:100}).weight,null);
  const input={market:0,fx:0,transfer:0};
  assert.deepEqual(volatilityRange(snapshot,input,10,252),{width:10,low:930,high:1070});
  assert.equal(volatilityRange(snapshot,input,340,252),null);
  const enriched={...snapshot,currency:'GBP',holdings:[{...security,fxImpact:6}]};
  const [group]=groupResults(enriched,{rows:[{ticker:security.ticker,total:11,currency:'GBP'}]});
  assert.equal(group.sector,'Technology');
  assert.equal(group.fx,6);
  assert.equal(group.total,11);
});
test('same-day observations require the requested currency and never forward fill missing dates',()=>{
  const at=Date.parse('2025-03-14T15:00Z');
  const accounts=[account,{...account,id:'b'}];
  const histories=accounts.map(a=>({accountId:a.id,currency:'USD',accountReturn:{valuePoints:[{at,value:1},{at:at+100,value:2}]}}));
  const [row]=alignedHistory(accounts,histories);
  assert.equal(row.day,'2025-03-14');
  assert.equal(row.points[0].value,2);
  histories[1].currency='EUR';
  assert.deepEqual(alignedHistory(accounts,histories),[]);
});
test('ETF weights require valid dates, distinct pairs and complete identifiers in the same owner/currency',()=>{
  const line=fund.isin+','+security.isin+',8';
  const read=text=>fundDisclosure(text,'2025-03-01','2025-03-03');
  const disclosure=read(line);
  assert.equal(portfolioOverlap([account],disclosure)[0].indirect,48);
  const divided=[{...account,snapshot:{...snapshot,holdings:[fund]}},{...account,personId:'other',snapshot:{...snapshot,holdings:[security]}}];
  assert.equal(portfolioOverlap(divided,disclosure).length,0);
  assert.throws(()=>read(line+'\n'+line));
  assert.throws(()=>read(line+'\n'+fund.isin+',US0079031078,98'));
  assert.throws(()=>fundDisclosure(line,'2025-03-04','2025-03-03'));
});
test('dividends keep fractional shares and month ends separate from published records',()=>{
  const rows=dividendProjection('2027-01-31',4,1.5,4,'2027-01-01');
  assert.equal(rows[1].date,'2027-04-30');
  assert.equal(rows[2].date,'2027-07-31');
  assert.equal(rows.reduce((sum,r)=>sum+r.value,0),6);
  assert.deepEqual(dividendProjection('2027-01-31',null,1.5,4,'2027-01-01'),[]);
});
