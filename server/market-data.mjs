import {worldMarkets} from '../src/data/market-dashboard.mjs';
import {PORTFOLIO_RANGES,portfolioRangeStart} from '../src/data/portfolio-history.mjs';
import {XMLParser} from 'fast-xml-parser';
import {readFileSync, mkdirSync, writeFileSync, renameSync} from 'node:fs';
import {dirname} from 'node:path';
import {marketDay, addDays,validDay} from '../src/data/calendar.mjs';
import {tradingDay,exchangeInstant} from '../src/data/market-session.mjs';
import {chartIndicators} from '../src/data/indicators.mjs';
import {supportsLevelHistory} from '../src/data/zone-roles.mjs';
import {isEquityKey} from '../src/data/instruments.mjs';
import {EXTRA_FUTURES_CHART_KEYS} from '../src/data/market-context.mjs';
import {validTradeHistory} from '../src/data/journal-chart.mjs';
import {SECTOR_ETF_KEYS} from '../src/data/sector-etfs.mjs';

export const FRAMES = {'2m':['2m','5d',120],'5m':['5m','5d',120],'15m':['15m','1mo',100],'30m':['30m','1mo',100],'1h':['1h','3mo',100],'4h':['1h','3mo',80],D:['1d','5y',120],W:['1d','5y',104],M:['1d','5y',48]};
const chartSymbols=['QQQ','SPY','NQ','ES','VIX','VXN','VIX1D','DXY','US10Y','US2Y',...EXTRA_FUTURES_CHART_KEYS];
export const supportsChart=(symbol,frame)=>(chartSymbols.includes(symbol)||isEquityKey(symbol))&&Object.hasOwn(FRAMES,frame)&&(symbol!=='US2Y'||frame==='D');
export const supportsSetup=(symbol,frame)=>isEquityKey(symbol)&&['2m','5m','15m','30m','1h','4h','D'].includes(frame);
const aliases={NQ:['NQ=F','future',10],ES:['ES=F','future',10],VIX:['^VIX','index',15],VXN:['^VXN','index',null],VIX1D:['^VIX1D','index',null],DXY:['DX-Y.NYB','index',null],US10Y:['^TNX','yield',15],US2Y:['US2Y','treasury',null],'CME_MINI:NQ1!':['NQ=F','future',10],'CME_MINI:ES1!':['ES=F','future',10],'CME_MINI:RTY1!':['RTY=F','future',10],'NYMEX:CL1!':['CL=F','future',30],'COMEX:GC1!':['GC=F','future',30]};
const usListingExchanges={NMS:'NASDAQ',NGM:'NASDAQ',NCM:'NASDAQ',NYQ:'NYSE',ASE:'AMEX',PCX:'NYSEARCA',BTS:'BATS',BATS:'BATS',CBOE:'CBOE'};
export function resolveSymbol(key){
  if(Object.hasOwn(worldMarkets,key)){
    const market=worldMarkets[key];
    return {key,symbol:market.symbol,kind:market.fx?'currency':'index',delayMinutes:null,market};
  }
  if(Object.hasOwn(aliases,key)){const [symbol,kind,delayMinutes]=aliases[key];return {key,symbol,kind,delayMinutes};}
  if(['QQQ','SPY'].includes(key))return {key,symbol:key,kind:'equity',delayMinutes:null};
  const earnings=/^EARNINGS:([A-Z][A-Z0-9.-]{0,14})$/.exec(key);
  if(earnings)return {key,symbol:earnings[1].replaceAll('.','-'),kind:'equity',delayMinutes:null,earnings:true};
  const match=/^(NASDAQ|NYSE|AMEX|CBOE|NYSEARCA|NYSEAMERICAN|BATS):([A-Z][A-Z0-9.]{0,9})$/.exec(key);
  return match?{key,symbol:match[2].replaceAll('.','-'),kind:'equity',delayMinutes:null}:null;
}
const validNumber=n=>typeof n==='number'&&Number.isFinite(n);
const iso=seconds=>new Date(seconds*1000).toISOString();
function resultOf(payload,asset){
  const r=payload?.chart?.result?.[0];
  if(payload?.chart?.error||!r||r.meta?.symbol!==asset.symbol)throw new Error('Yahoo did not return this symbol.');
  const type=r.meta.instrumentType;
  if(asset.market&&(r.meta.currency!==asset.market.currency||
     (asset.market.fx?type!=='CURRENCY':r.meta.exchangeTimezoneName!==asset.market.zone)))
    throw Error('Market identity mismatch.');
  if(asset.kind==='equity'&&!['EQUITY','ETF','MUTUALFUND'].includes(type))throw new Error('Yahoo instrument type does not match this listing.');
  if(asset.kind==='index'&&type!=='INDEX')throw new Error('Yahoo instrument type does not match this index.');
  if(asset.kind==='future'&&type!=='FUTURE')throw new Error('Yahoo instrument type does not match this future.');
  return r;
}
export function parseYahoo(payload,asset,now=Date.now(),{extended=false}={}){
  const r=resultOf(payload,asset),m=r.meta;
  if(!validNumber(m.regularMarketPrice)||m.regularMarketPrice<=0||!validNumber(m.regularMarketTime)||m.regularMarketTime*1000>now+300000)throw new Error('Yahoo returned an invalid quote.');
  // previousClose is the preceding session; chartPreviousClose can be the start of a multi-day range.
  const previous=validNumber(m.previousClose)&&m.previousClose>0?m.previousClose:null;
  const change=previous===null?null:m.regularMarketPrice-previous;
  const q=r.indicators?.quote?.[0];
  const local=asset.market&&new Intl.DateTimeFormat('en-CA',{timeZone:asset.market.zone,year:'numeric',month:'2-digit',day:'2-digit'});
  const dateOf=t=>local?local.format(t*1000):marketDay(t*1000);
  const day=dateOf(m.regularMarketTime);
  const regularPeriods=(Array.isArray(m.tradingPeriods)?m.tradingPeriods:m.tradingPeriods?.regular||[]).flat(Infinity).concat(m.currentTradingPeriod?.regular||[]);
  const points=(r.timestamp||[]).flatMap((t,i)=>validNumber(q?.close?.[i])&&t<=m.regularMarketTime&&dateOf(t)===day&&(!extended||asset.kind!=='equity'||regularPeriods.some(p=>t>=p.start&&t<=p.end))?[q.close[i]]:[]);
  const stride=Math.max(1,Math.ceil(points.length/48));
  const trend=points.filter((_,i)=>i%stride===0||i===points.length-1);
  const regular={provider:'Yahoo Finance',providerSymbol:asset.symbol,name:m.shortName||m.longName||asset.symbol,kind:asset.kind,currency:m.currency||null,price:m.regularMarketPrice,previousClose:previous,change,changePercent:previous===null?null:change/previous*100,observedAt:iso(m.regularMarketTime),sessionDate:day,sessionEnd:validNumber(m.currentTradingPeriod?.regular?.end)?iso(m.currentTradingPeriod.regular.end):null,delayMinutes:asset.delayMinutes,volume:validNumber(m.regularMarketVolume)?m.regularMarketVolume:null,trend,sourceUrl:`https://finance.yahoo.com/quote/${encodeURIComponent(asset.symbol)}/`,session:asset.kind==='equity'?'Regular session':'Market quote',sessionType:'regular'};
  if(asset.market)regular.marketZone=asset.market.zone;
  regular.exchangeName=typeof m.exchangeName==='string'?m.exchangeName:null;
  regular.instrumentType=m.instrumentType;
  if(!extended||asset.kind!=='equity')return regular;
  // regularMarketPrice remains the regular close during pre/post-market. Use only
  // real chart observations inside the source's currently active extended period.
  for(const type of ['pre','post']){
    const period=m.currentTradingPeriod?.[type];
    if(!validNumber(period?.start)||!validNumber(period?.end)||now/1000<period.start||now/1000>=period.end)continue;
    const today=marketDay(now);
    if(type==='post'&&day!==today)continue;
    const observed=(r.timestamp||[]).flatMap((t,i)=>validNumber(t)&&t>=period.start&&t<period.end&&t>m.regularMarketTime&&t<=now/1000&&marketDay(t*1000)===today&&validNumber(q?.close?.[i])&&q.close[i]>0?[{time:t,price:q.close[i]}]:[]).sort((a,b)=>a.time-b.time);
    const latest=observed.at(-1);if(!latest)continue;
    const delta=latest.price-regular.price,stride=Math.max(1,Math.ceil(observed.length/48));
    return {...regular,price:latest.price,previousClose:regular.price,change:delta,changePercent:delta/regular.price*100,observedAt:iso(latest.time),sessionDate:today,sessionEnd:iso(period.end),volume:null,trend:observed.filter((_,i)=>i%stride===0||i===observed.length-1).map(p=>p.price),session:type==='pre'?'Pre-market':'After-hours',sessionType:type,priceSource:'chart-close',regularReference:{price:regular.price,observedAt:regular.observedAt,sessionDate:regular.sessionDate,changePercent:regular.changePercent,provider:regular.provider}};
  }
  return regular;
}
const sourceBarSeconds={'1m':60,'2m':120,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':3600};
export function parseCandles(payload,asset,frame,now=Date.now(),{full=false,extended=false,strictTime=false,allowEmpty=false}={}){
  const r=resultOf(payload,asset),q=r.indicators?.quote?.[0],intraday=!['D','W','M'].includes(frame);
  const seconds=sourceBarSeconds[frame];
  const source=r.meta.tradingPeriods;
  const periods=[Array.isArray(source)?source:source?.regular,r.meta.currentTradingPeriod?.regular].flat(Infinity)
    .filter(p=>validNumber(p?.start)&&validNumber(p?.end));
  const extendedPeriods=extended?['pre','post'].flatMap(type=>[source?.[type]||[],r.meta.currentTradingPeriod?.[type]||[]].flat(Infinity)
    .filter(p=>validNumber(p?.start)&&validNumber(p?.end)&&p.end>p.start).map(p=>({...p,type}))) : [];
  const seen=new Set();
  let rows=(r.timestamp||[]).flatMap((t,i)=>{
    const o=q?.open?.[i],c=q?.close?.[i],l=q?.low?.[i],h=q?.high?.[i],v=q?.volume?.[i];
    if(!validNumber(t)||t*1000>now+(strictTime?0:300000)||seen.has(t)||![o,c,l,h].every(n=>validNumber(n)&&n>0)||l>Math.min(o,c)||h<Math.max(o,c)||h<l)return [];
    seen.add(t);
    const day=marketDay(t*1000);
    // Use the source's actual sessions (including early closes). Do not turn the closing quote marker into another candle.
    const period=intraday?(periods.find(p=>t>=p.start&&t<p.end)||extendedPeriods.find(p=>t>=p.start&&t<p.end)):null;
    if(intraday&&!period)return [];
    // Yahoo can append a quote at the last trade's exact second inside a regular candle.
    // Keep the quote in parseYahoo, but only interval-aligned equity bars enter OHLC history.
    if(period&&!period.type&&asset.kind==='equity'&&(t-period.start)%seconds!==0)return [];
    const sourceEnd=r.meta.currentTradingPeriod?.regular?.end;
    const suppliedEnd=validNumber(sourceEnd)&&marketDay((sourceEnd-1)*1000)===day?sourceEnd:null;
    // DXY trades beyond the U.S. equity close; VIX1D can publish through the
    // quarter-hour after it. Do not project those final daily closes at 16:00.
    const indexEnd=asset.symbol==='DX-Y.NYB'?Date.parse(exchangeInstant(addDays(day,1),0))/1000:['^VIX1D','^VXN'].includes(asset.symbol)?Date.parse(tradingDay(day).close||`${day}T21:00:00Z`)/1000+900:null;
    const dailyEnd=indexEnd?Math.max(indexEnd,suppliedEnd||0):suppliedEnd??(asset.kind==='future'?Date.parse(exchangeInstant(addDays(day,1),0))/1000:Date.parse(tradingDay(day).close||`${day}T21:00:00Z`)/1000);
    const end=intraday?Math.min(t+seconds,period.end):dailyEnd;
    return [{timestamp:t,date:day,sessionDate:period?marketDay((period.end-1)*1000):day,ohlc:[o,c,l,h],volume:validNumber(v)&&v>=0?v:null,start:period?.start,end,sessionEnd:period?.end,complete:now/1000>=end,partial:now/1000<end||(intraday&&end-t<seconds),...(extended&&{sessionType:period?.type||'regular'})}];
  }).sort((a,b)=>a.timestamp-b.timestamp);
  if(frame==='4h'||frame==='W'||frame==='M')rows=aggregateCandles(rows,frame,now);
  if(!rows.length&&!allowEmpty)throw new Error('Yahoo returned no valid candles.');
  return full?rows:rows.slice(-FRAMES[frame][2]).map(({timestamp,date,ohlc,volume,partial})=>({timestamp,date,ohlc,volume,partial}));
}
function aggregateCandles(rows,frame,now){
  const groups=new Map();
  for(const row of rows){
    let key;
    if(frame==='4h')key=`${row.start}:${Math.floor((row.timestamp-row.start)/14400)}`;
    else if(frame==='M')key=row.date.slice(0,7);
    else {const d=new Date(`${row.date}T12:00:00Z`);key=addDays(row.date,-(d.getUTCDay()+6)%7);}
    let group=groups.get(key);
    if(!group){group={...row,ohlc:[...row.ohlc],volume:0,count:0,partial:false,key};groups.set(key,group);}
    group.ohlc[1]=row.ohlc[1];group.ohlc[2]=Math.min(group.ohlc[2],row.ohlc[2]);group.ohlc[3]=Math.max(group.ohlc[3],row.ohlc[3]);
    group.volume=group.volume===null||row.volume===null?null:group.volume+row.volume;group.count++;group.end=row.end;group.lastDate=row.date;group.partial ||= row.partial;group.complete &&= row.complete;
  }
  return [...groups.values()].map(g=>{
    if(frame==='4h'){
      const start=g.start+Math.floor((g.timestamp-g.start)/14400)*14400,end=Math.min(start+14400,g.sessionEnd);
      g.partial ||= g.timestamp!==start||end-start<14400||g.count<Math.ceil((end-start)/3600)||now/1000<end;
      g.complete &&= g.timestamp===start&&g.end===end&&g.count===Math.ceil((end-start)/3600)&&now/1000>=end;
    }else{
      const last=frame==='W'?addDays(g.key,4):new Date(Date.UTC(+g.key.slice(0,4),+g.key.slice(5,7),0,12)).toISOString().slice(0,10);
      const close=tradingDay(last).close||`${last}T21:00:00Z`;
      g.partial ||= now<Date.parse(close);
    }
    return g;
  });
}

function setupCoverage(rows,session,step,cutoff){
  const {date,open,close}=session;
  const closed=new Map(rows.filter(row=>row.complete&&row.sessionDate===date)
    .map(row=>[row.start===undefined?open:row.timestamp,row.end]));
  const missing=[];
  let expected=0,through=open;
  for(let start=open;start<close;start+=step){
    const end=Math.min(start+step,close);
    if(end>cutoff)break;
    expected++;
    through=end;
    if(closed.get(start)!==end)missing.push(start);
  }
  return {expected,missing,through};
}

// IBKR supplies native half-hours for longer setups. Anchor larger bars at
// the opening bell and require every constituent through the actual close.
function aggregateClosedSetupBars(rows,step){
  const groups=new Map();
  for(const row of rows){
    const start=row.start+Math.floor((row.timestamp-row.start)/step)*step;
    if(!groups.has(start))groups.set(start,[]);
    groups.get(start).push(row);
  }
  const result=[];
  for(const [start,parts] of groups){
    const first=parts[0],last=parts.at(-1),end=Math.min(start+step,first.sessionEnd);
    if(first.timestamp!==start||last.end!==end||parts.some((p,i)=>i>0&&parts[i-1].end!==p.timestamp))continue;
    result.push({...first,end,partial:end-start<step,
      ohlc:[first.ohlc[0],last.ohlc[1],Math.min(...parts.map(p=>p.ohlc[2])),Math.max(...parts.map(p=>p.ohlc[3]))],
      volume:parts.every(p=>p.volume!==null)?parts.reduce((sum,p)=>sum+p.volume,0):null});
  }
  return result;
}

function rebuildSetupBars(minutes,missing,session,step){
  const byTime=new Map(minutes.filter(row=>row.complete&&row.start===session.open&&row.sessionEnd===session.close)
    .map(row=>[row.timestamp,row]));
  const rebuilt=[];
  for(const start of missing){
    const end=Math.min(start+step,session.close),parts=[];
    for(let t=start;t<end;t+=60){
      const row=byTime.get(t);
      if(!row||row.end!==t+60||row.volume===null)break;
      parts.push(row);
    }
    if(parts.length*60!==end-start)continue;
    const ohlc=[parts[0].ohlc[0],parts.at(-1).ohlc[1],Math.min(...parts.map(p=>p.ohlc[2])),Math.max(...parts.map(p=>p.ohlc[3]))];
    rebuilt.push({...parts[0],end,ohlc,volume:parts.reduce((sum,p)=>sum+p.volume,0),partial:end-start<step});
  }
  return rebuilt;
}

function chartCoverage(rows,observedThrough,frame){
  const step={'2m':120,'5m':300,'15m':900,'30m':1800,'1h':3600}[frame],last=rows.at(-1);
  if(!step||!last||!Number.isFinite(last.start)||!Number.isFinite(last.sessionEnd))return null;
  const {start,sessionEnd}=last;
  const sessionRows=rows.filter(row=>row.start===start),first=sessionRows[0];
  const close=Math.min(observedThrough/1000,sessionEnd),expected=close>=sessionEnd?sessionEnd:start+Math.floor((close-start)/step)*step;
  const completedThrough=sessionRows.findLast(row=>row.complete)?.end??start;
  return {sessionDate:last.sessionDate,completedThrough:completedThrough>start?iso(completedThrough):null,
    hasGaps:first.timestamp!==start||sessionRows.some((row,i)=>i>0&&row.timestamp!==sessionRows[i-1].end)||completedThrough<expected};
}

function chartWindow(rows,window,time){
  if(!window)return {rows};
  const end=window.before?rows.findLastIndex(row=>time(row)<Date.parse(window.before))+1:rows.length;
  const limit=Math.min(window.limit||80,120),start=Math.max(0,end-limit),display=rows.slice(start,end);
  return {rows:rows.slice(0,end),display,history:{oldestAvailable:rows.length?new Date(time(rows[0])).toISOString():null,
    nextBefore:start>0?new Date(time(display[0])).toISOString():null}};
}

function completedChartHistory(rows,frame){
  const closed=rows.filter(row=>row.complete&&(!['W','M'].includes(frame)||!row.partial));
  if(!closed.length)return null;
  const high=closed.reduce((a,b)=>a.ohlc[3]>=b.ohlc[3]?a:b);
  const low=closed.reduce((a,b)=>a.ohlc[2]<=b.ohlc[2]?a:b);
  return {completedCount:closed.length,first:iso(closed[0].timestamp),last:iso(closed.at(-1).timestamp),
    firstClose:closed[0].ohlc[1],lastClose:closed.at(-1).ohlc[1],highestHigh:{at:iso(high.timestamp),price:high.ohlc[3]},lowestLow:{at:iso(low.timestamp),price:low.ohlc[2]}};
}
export function parseTreasuryHistory(xml,now=Date.now()){
  const doc=new XMLParser({removeNSPrefix:true}).parse(xml);
  const entries=doc?.feed?.entry;const list=Array.isArray(entries)?entries:entries?[entries]:[];
  const rows=list.map(e=>e.content?.properties).filter(p=>typeof p?.NEW_DATE==='string'&&validNumber(p.BC_2YEAR)&&p.BC_2YEAR>=0).map(p=>({date:p.NEW_DATE.slice(0,10),price:p.BC_2YEAR})).filter(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&p.date<=marketDay(now)).sort((a,b)=>a.date.localeCompare(b.date));
  if(!rows.length)throw new Error('Treasury did not return a 2-year rate.');
  return [...new Map(rows.map(row=>[row.date,row])).values()];
}
function treasuryQuote(rows){
  const last=rows.at(-1),previous=rows.at(-2)?.price??null;
  return {provider:'U.S. Treasury',providerSymbol:'US2Y',kind:'treasury',name:'Daily 2-year par yield',price:last.price,previousClose:previous,change:previous===null?null:last.price-previous,changePercent:null,sessionDate:last.date,observedAt:null,trend:rows.slice(-30).map(r=>r.price),delayMinutes:null,sourceUrl:'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve',session:'Daily reading'};
}
export function parseTreasury(xml,now=Date.now()){return treasuryQuote(parseTreasuryHistory(xml,now));}
export function quoteIsOld(quote,now=Date.now()){
  const today=marketDay(now);
  if(quote.sessionDate<addDays(today,-7))return true;
  if(quote.marketZone)return now-Date.parse(quote.observedAt)>24*3600000;
  if(quote.kind==='treasury')return quote.sessionDate<addDays(today,-4);
  if(quote.kind==='equity'&&['pre','post'].includes(quote.sessionType))return quote.sessionDate!==today||now-Date.parse(quote.observedAt)>30*60000||now>=Date.parse(quote.sessionEnd);
  if(quote.kind==='future')return now-Date.parse(quote.observedAt)>(([0,6].includes(new Date(`${today}T12:00Z`).getUTCDay()))?72:28)*3600000;
  for(let i=0;i<10;i++){
    const day=tradingDay(addDays(today,-i));
    if(day.kind==='session'&&now>=Date.parse(day.open)+30*60000){
      if(quote.sessionDate<day.day)return true;
      if(quote.sessionDate===day.day&&now<Date.parse(day.close)+30*60000&&now-Date.parse(quote.observedAt)>30*60000)return true;
      const end=quote.sessionEnd&&marketDay(quote.sessionEnd)===quote.sessionDate?Date.parse(quote.sessionEnd):Date.parse(day.close);
      if(quote.sessionDate===day.day&&now>=end&&Date.parse(quote.observedAt)<end-30*60000)return true;
      return false;
    }
  }
  return false;
}
const unavailable=message=>({status:'unavailable',message,quote:null});
const PRICE_RANGES={'1D':['5m','5d','5m'],'1W':['15m','1mo','15m'],'1M':['1h','3mo','1h'],'3M':['1d','5y','D'],YTD:['1d','5y','D'],'1Y':['1d','5y','D'],MAX:['1d','max','D']};
export const supportsPriceHistory=(symbol,range)=>(isEquityKey(symbol)||['QQQ','SPY'].includes(symbol))&&PORTFOLIO_RANGES.includes(range);
export function parsePriceHistory(payload,asset,range,now=Date.now()){
  if(!PRICE_RANGES[range]||asset?.kind!=='equity')throw Error('Unsupported stock price history.');
  const granularity=payload?.chart?.result?.[0]?.meta?.dataGranularity;
  if(granularity&&granularity!==PRICE_RANGES[range][0])throw Error('Source price interval does not match the requested history.');
  const quote=parseYahoo(payload,asset,now),cutoff=Math.min(now,Date.parse(quote.observedAt));
  const rows=parseCandles(payload,asset,PRICE_RANGES[range][2],cutoff,{full:true}).filter(r=>r.timestamp*1000<=cutoff);
  const selected=range==='MAX'?rows:range==='1D'?rows.filter(r=>r.sessionDate===quote.sessionDate):rows.filter(r=>r.timestamp*1000>=portfolioRangeStart(range,now));
  const points=[...new Map(selected.map(r=>[Math.min(r.end*1000,cutoff),r.ohlc[1]])).entries()].map(([at,value])=>({at,value}));
  if(!points.length)throw Error('No prices in the selected period.');
  if(cutoff>=points.at(-1).at){if(cutoff===points.at(-1).at)points.at(-1).value=quote.price;else points.push({at:cutoff,value:quote.price});}
  const baseline=range==='1D'?quote.previousClose:points[0].value;
  const change=baseline>0?quote.price-baseline:null;
  return {quote,points,change,changePercent:change===null?null:change/baseline*100,from:points[0].at,to:cutoff,basis:range==='1D'?'Previous regular-session close':'First available price in this range',range,interval:PRICE_RANGES[range][0]};
}
const historyVenues={NASDAQ:{sources:['NMS','NGM','NCM'],zone:'America/New_York'},NYSE:{sources:['NYQ'],zone:'America/New_York'},NYSEARCA:{sources:['PCX'],zone:'America/New_York'},AMEX:{sources:['ASE'],zone:'America/New_York'},LSE:{sources:['LSE'],zone:'Europe/London',suffix:'.L',label:'London'},SIX:{sources:['EBS'],zone:'Europe/Zurich',suffix:'.SW',label:'Swiss'}};
export function resolvePortfolioPriceSymbol(key,expected){
  if(key==='LSE:VUAA'||key==='SIX:EQAC')expected={exchange:key.split(':')[0],currency:'USD',type:'ETF'};
  if(expected){
    const [exchange,symbol,...extra]=String(key).split(':'),venue=Object.hasOwn(historyVenues,exchange)?historyVenues[exchange]:null;
    if(!venue||extra.length||expected.exchange!==exchange||expected.currency!=='USD'||!['ETF','EQUITY'].includes(expected.type)||!/^([A-Z][A-Z0-9.]{0,9})$/.test(symbol||'')||(venue.suffix&&expected.type!=='ETF'))return null;
    return {key,symbol:venue.suffix?symbol+venue.suffix:symbol.replaceAll('.','-'),kind:'equity',portfolioExpected:expected,portfolioVenue:venue,...(venue.suffix?{portfolioDailyZone:venue.zone}:{})};
  }
  return resolveSymbol(key);
}
function overseasPortfolioCandles(result,asset,cutoff){
  const m=result.meta,q=result.indicators?.quote?.[0],seen=new Set();
  const localDay=new Intl.DateTimeFormat('en-CA',{timeZone:asset.portfolioDailyZone,year:'numeric',month:'2-digit',day:'2-digit'});
  return (result.timestamp||[]).flatMap((t,i)=>{
    const o=q?.open?.[i],c=q?.close?.[i],l=q?.low?.[i],h=q?.high?.[i];
    if(!validNumber(t)||![o,c,l,h].every(n=>validNumber(n)&&n>0)||l>Math.min(o,c)||h<Math.max(o,c)||h<l)return [];
    const sessionDate=localDay.format(t*1000),at=Date.parse(exchangeInstant(sessionDate,16));
    // These venues close before the account's 16:00 New York daily mark.
    // Use the listing's local bar date, without applying US holidays.
    const end=m.currentTradingPeriod?.regular?.end;
    const suppliedEnd=validNumber(end)&&localDay.format((end-1)*1000)===sessionDate?end*1000:0;
    if(t*1000>at||suppliedEnd>at||at>cutoff)return [];
    if(seen.has(sessionDate))throw Error('Duplicate listing daily price.');seen.add(sessionDate);
    return [{timestamp:t,sessionDate,ohlc:[o,c,l,h]}];
  }).sort((a,b)=>a.timestamp-b.timestamp);
}
function yahooSplits(result){
  return Object.values(result.events?.splits||{}).map(s=>{
    if(!validNumber(s.date)||!validNumber(s.numerator)||!validNumber(s.denominator)||s.numerator<=0||s.denominator<=0)throw Error('Invalid split adjustment.');
    return {at:s.date*1000,ratio:s.numerator/s.denominator};
  });
}
export function parsePortfolioPrices(payload,asset,cutoff=Date.now()){
  const result=resultOf(payload,asset);
  if(asset.kind!=='equity'||result.meta.dataGranularity!=='1d'||!result.meta.currency)throw Error('Daily listing prices could not be verified.');
  const expected=asset.portfolioExpected,venue=asset.portfolioVenue,m=result.meta;
  if(expected&&(m.currency!==expected.currency||m.instrumentType!==expected.type||!venue.sources.includes(m.exchangeName)||m.exchangeTimezoneName!==venue.zone))throw Error('Historical price identity does not match the broker listing.');
  const splits=yahooSplits(result);
  // Yahoo closes are split-adjusted. Reconstruct prices in the share units
  // held at each date; dividend-adjusted closes are intentionally not used.
  const rows=asset.portfolioDailyZone?overseasPortfolioCandles(result,asset,cutoff):parseCandles(payload,asset,'D',cutoff,{full:true});
  const points=rows.map(row=>({at:Date.parse(exchangeInstant(row.sessionDate,16)),value:row.ohlc[1]*splits.filter(s=>s.at>row.timestamp*1000).reduce((n,s)=>n*s.ratio,1)})).filter(p=>p.at<=cutoff);
  if(!points.length)throw Error('No completed daily listing prices.');
  return {currency:result.meta.currency,points,provider:'Yahoo Finance',shareBasis:'historical',splitAdjustments:splits,basis:asset.portfolioDailyZone?`${venue.label} daily close sampled at 16:00 New York; split adjustments reversed to historical share units`:'Daily close; split adjustments reversed to historical share units'};
}
export function parseBenchmarkPrices(payload,asset,cutoff=Date.now()){
  const r=resultOf(payload,asset),adjusted=r.indicators?.adjclose?.[0]?.adjclose;
  if(!['SPY','QQQ'].includes(asset.symbol)||r.meta.currency!=='USD'||r.meta.instrumentType!=='ETF'||r.meta.dataGranularity!=='1d'||!Array.isArray(adjusted))throw Error('Verified benchmark adjusted closes are unavailable.');
  const points=(r.timestamp||[]).flatMap((t,i)=>{
    if(!validNumber(t))return [];const date=marketDay(t*1000),session=tradingDay(date),at=Date.parse(session.close||exchangeInstant(date,16)),value=adjusted[i];
    return at<=cutoff&&validNumber(value)&&value>0?[{at,value}]:[];
  }).sort((a,b)=>a.at-b.at);
  if(!points.length)throw Error('No completed benchmark closes.');
  return {currency:'USD',points,provider:'Yahoo Finance',basis:'Dividend- and split-adjusted daily close'};
}
function cfdStockIdentity(result,name){
  const meta=result.meta;
  if(!['EQUITY','ETF'].includes(meta.instrumentType)||meta.currency!=='USD'||meta.exchangeTimezoneName!=='America/New_York'||
    !['NMS','NGM','NCM','NYQ','ASE','PCX','BTS','BATS','CBOE'].includes(meta.exchangeName))return false;
  const normalize=value=>String(value||'').toLowerCase().replaceAll('&',' and ').replace(/[^a-z0-9]+/g,' ').trim();
  const expected=normalize(name);
  // SPY also appears under this distribution-class label in Trading 212 exports.
  if(meta.symbol==='SPY'&&meta.instrumentType==='ETF'&&['state street spdr s and p 500 etf dist','spdr s and p 500 etf trust'].includes(expected))return true;
  return !!expected&&[meta.shortName,meta.longName].some(value=>{
    const reported=normalize(value);
    return reported===expected||reported.startsWith(expected+' ')||(reported.length>=10&&expected.startsWith(reported+' '));
  });
}
export function createMarketService({fetcher=fetch,now=()=>Date.now(),cachePath=null}={}){
  const cache=new Map(),failures=new Map(),pending=new Map();let blockedUntil=0,active=0,saveTimer;const queue=[];
  if(cachePath)try{const data=JSON.parse(readFileSync(cachePath,'utf8'));if(data.version===1){for(const [k,v] of data.entries.slice(-192))if(now()-v.fetchedAt<86400000)cache.set(k,v);for(const [k,v] of (data.failures||[]).slice(-192))if(v>now())failures.set(k,v);blockedUntil=Math.min(now()+86400000,Number(data.blockedUntil)||0);}}catch{}
  function persist(){if(!cachePath||saveTimer)return;saveTimer=setTimeout(()=>{saveTimer=null;try{mkdirSync(dirname(cachePath),{recursive:true});writeFileSync(`${cachePath}.tmp`,JSON.stringify({version:1,entries:[...cache],failures:[...failures],blockedUntil}),{mode:0o600});renameSync(`${cachePath}.tmp`,cachePath);}catch{}},250);saveTimer.unref();}
  async function limited(fn){if(active>=3)await new Promise(r=>queue.push(r));else active++;try{return await fn();}finally{const next=queue.shift();if(next)next();else active--;}}
  async function request(url,isYahoo=true){
    if(isYahoo&&now()<blockedUntil)throw new Error('Yahoo is temporarily rate-limited. Automatic retry is scheduled.');
    const response=await fetcher(url,{headers:{'User-Agent':'OpeningBell/1.0 (personal market dashboard)','Accept':isYahoo?'application/json':'application/xml'},redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok){if(isYahoo&&[403,429].includes(response.status)){const retry=response.headers.get('retry-after'),seconds=Number(retry),until=retry&&Number.isFinite(seconds)?now()+seconds*1000:Date.parse(retry);blockedUntil=Math.max(now()+300000,Math.min(now()+86400000,until||0));}throw Object.assign(new Error(response.status===404?'Symbol unavailable from Yahoo.':`Source unavailable (HTTP ${response.status}).`),{status:response.status});}
    const reader=response.body.getReader();const parts=[];let size=0;
    while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>6_000_000){await reader.cancel();throw new Error('Source response too large.');}parts.push(value);}
    return Buffer.concat(parts).toString('utf8');
  }
  async function get(key,ttl,load){
    const old=cache.get(key);
    if(old&&now()-old.fetchedAt<ttl)return {...old.data,fetchedAt:new Date(old.fetchedAt).toISOString(),status:'ok'};
    const fallback=()=>old&&now()-old.fetchedAt<86400000?{...old.data,fetchedAt:new Date(old.fetchedAt).toISOString(),status:'stale',message:'Cached reading · source refresh unavailable.'}:unavailable('Source unavailable. Retrying automatically.');
    if((failures.get(key)||0)>now())return fallback();
    if(pending.has(key))return pending.get(key);
    const task=limited(async()=>{try{const data=await load();cache.delete(key);cache.set(key,{data,fetchedAt:now()});while(cache.size>192)cache.delete(cache.keys().next().value);failures.delete(key);persist();return {...data,status:'ok',fetchedAt:new Date(now()).toISOString()};}catch{failures.set(key,Math.max(now()+300000,blockedUntil));while(failures.size>192)failures.delete(failures.keys().next().value);persist();return fallback();}}).finally(()=>pending.delete(key));
    pending.set(key,task);return task;
  }
  function markAge(value){if(value.quote&&quoteIsOld(value.quote,now()))return {...value,status:'stale',message:'The source quote is older than the expected session.'};return value;}
  async function quoteAsset(asset){
    return markAge(await get(`quote:${asset.kind==='equity'?'extended:':''}${asset.symbol}`,asset.kind==='treasury'?3600000:60000,async()=>{
      if(asset.kind==='treasury'){
        const year=marketDay(now()).slice(0,4);let xml=await request(`https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=${year}`,false);
        // Early January can precede the first publication for the new year.
        if(!xml.includes('BC_2YEAR'))xml=await request(`https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=${+year-1}`,false);
        return {quote:parseTreasury(xml,now())};
      }
      const payload=JSON.parse(await request(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.symbol)}?interval=5m&range=5d&includePrePost=${asset.kind==='equity'}`));
      return {quote:parseYahoo(payload,asset,now(),{extended:true})};
    }));
  }
  async function quote(key){
    const asset=resolveSymbol(key);if(!asset)return unavailable('No verified Yahoo mapping for this exchange/instrument.');
    const result=await quoteAsset(asset);
    // Calendar symbols do not invent an exchange-prefixed watchlist identity.
    // Validate provider metadata even for entries returned from the shared cache.
    if(asset.earnings&&result.quote&&(result.quote.currency!=='USD'||result.quote.instrumentType!=='EQUITY'||!Object.hasOwn(usListingExchanges,result.quote.exchangeName)))return unavailable('The source did not verify a U.S. stock listing for this earnings symbol.');
    if(SECTOR_ETF_KEYS.has(key)&&result.quote&&(result.quote.currency!=='USD'||result.quote.instrumentType!=='ETF'||result.quote.exchangeName!=='PCX'))return unavailable('Yahoo Finance did not verify this NYSE Arca ETF listing.');
    return result;
  }
  async function priceHistory(symbol,range){
    if(!supportsPriceHistory(symbol,range))return {...unavailable('Unsupported stock or period.'),symbol,range};
    const asset=resolveSymbol(symbol),[interval,sourceRange]=PRICE_RANGES[range];
    // Yahoo silently changes range=max to quarterly bars. Explicit dates retain daily history.
    const period=sourceRange==='max'?`period1=-2208988800&period2=${Math.floor(now()/1000)}`:`range=${sourceRange}`;
    const raw=await get(`history:${asset.symbol}:${interval}:${sourceRange==='max'?'full-daily':sourceRange}`,60000,async()=>{
      const payload=JSON.parse(await request(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.symbol)}?interval=${interval}&${period}&includePrePost=false`));
      parsePriceHistory(payload,asset,range,now());return {payload};
    });
    if(!raw.payload)return {...raw,symbol,range,points:[]};
    try{return markAge({...parsePriceHistory(raw.payload,asset,range,Math.min(now(),Date.parse(raw.fetchedAt))),status:raw.status,message:raw.message,fetchedAt:raw.fetchedAt,symbol});}
    catch{return {...unavailable('Stock price history is unavailable for this period.'),symbol,range,points:[]};}
  }
  async function portfolioPrices(symbol,from,to,expected){
    const asset=resolvePortfolioPriceSymbol(symbol,expected);
    if(!asset||asset.kind!=='equity'||!Number.isFinite(from)||!Number.isFinite(to)||from>=to)throw Error('Historical listing is unsupported.');
    const first=Math.floor((from-7*86400000)/86400000),last=Math.floor(to/86400000);
    const raw=await get(`portfolio-prices:${asset.symbol}:${first}:${last}`,3600000,async()=>{
      try{return {payload:JSON.parse(await request(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.symbol)}?interval=1d&period1=${first*86400}&period2=${Math.floor(to/1000)}&events=splits&includePrePost=false`))};}
      catch(e){if(e.status===404)return {priceMissing:true};throw e;}
    });
    if(raw.priceMissing)throw Object.assign(Error('Yahoo Finance has no daily history for '+symbol+'.'),{status:404});
    if(!raw.payload||raw.status!=='ok')throw Error('Verified daily history is unavailable for '+symbol+'.');
    try{return parsePortfolioPrices(raw.payload,asset,Math.min(to,Date.parse(raw.fetchedAt)));}
    catch(e){throw Object.assign(e,{status:422});}
  }
  async function benchmarkPrices(symbol,from,to){
    if(!['SPY','QQQ'].includes(symbol)||!Number.isFinite(from)||!Number.isFinite(to)||from>=to)throw Error('Unsupported benchmark range.');
    const asset=resolveSymbol(symbol),first=Math.floor((from-7*86400000)/86400000),last=Math.floor(to/86400000);
    const raw=await get(`benchmark:${symbol}:${first}:${last}`,3600000,async()=>{
      const payload=JSON.parse(await request(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&period1=${first*86400}&period2=${Math.floor(to/1000)}&events=div%2Csplits&includePrePost=false`));
      parseBenchmarkPrices(payload,asset,to);return {payload};
    });
    if(!raw.payload||raw.status!=='ok')throw Error('Benchmark history is unavailable.');
    return parseBenchmarkPrices(raw.payload,asset,Math.min(to,Date.parse(raw.fetchedAt)));
  }
  function chartHistory(asset,interval,range,ttl=60000){
    return get(`history:${asset.symbol}:${interval}:${range}`,ttl,async()=>({payload:JSON.parse(await request(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.symbol)}?interval=${interval}&range=${range}&includePrePost=false`))}));
  }
  async function listedEquity(symbol){
    if(!/^[A-Z][A-Z0-9.]{0,9}$/.test(symbol))return null;
    const {quote:reading}=await quoteAsset({symbol:symbol.replaceAll('.','-'),kind:'equity',delayMinutes:null});
    if(reading?.currency!=='USD'||!['EQUITY','ETF'].includes(reading.instrumentType)||!Object.hasOwn(usListingExchanges,reading.exchangeName))return null;
    return `${usListingExchanges[reading.exchangeName]}:${symbol}`;
  }
  async function livePrimaryChart(symbol,readLive,{withEvidence=false,window}={}){
    if(!await readLive(symbol))return null;
    const asset=resolveSymbol(symbol),daily=await chartHistory(asset,'1d','5y');
    // A reconnect or stale trade while the daily context loads must not return a live chart.
    const live=await readLive(symbol);
    if(!live)return null;
    const cutoff=now(),page=chartWindow(live.rows,window,row=>row.timestamp*1000),limit=page.display?.length??FRAMES['2m'][2];
    if(!page.rows.length)return null;
    let dailyRows=[],dailyStatus=daily.status;
    try{dailyRows=parseCandles(daily.payload,asset,'D',Math.min(cutoff,Date.parse(daily.fetchedAt)),{full:true});}
    catch{dailyStatus='unavailable';}
    const indicators=chartIndicators({rows:page.rows,dailyRows,frame:'2m',now:cutoff,limit,kind:asset.kind,dailyStatus,dailyFetchedAt:daily.fetchedAt});
    if(withEvidence)return {status:'ok',provider:'IBKR',symbol,timeframe:'2m',fetchedAt:new Date(live.observedAt).toISOString(),
      quote:live.quote,candles:page.display||live.rows.slice(-limit),indicators,history:page.history,coverage:chartCoverage(live.rows,live.observedAt,'2m')};
    const candles=live.rows.slice(-limit).map(({timestamp,date,ohlc,volume,complete})=>({timestamp,date,ohlc,volume,partial:!complete}));
    return {status:'ok',provider:'IBKR',symbol,timeframe:'2m',fetchedAt:new Date(live.observedAt).toISOString(),quote:live.quote,candles,indicators};
  }
  async function chart(symbol,frame,{closedOnly=false,withEvidence=false,window}={}){
    if(!supportsChart(symbol,frame))return unavailable('Unsupported chart.');
    if(symbol==='US2Y'){
      const year=Number(marketDay(now()).slice(0,4));
      const data=await get(`history:US2Y:daily:${year}`,3600000,async()=>{
        const collected=[];
        // Two fixed years keep a full year of observations available across January.
        for(const y of [year-1,year]){
          const xml=await request(`https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=${y}`,false);
          if(xml.includes('BC_2YEAR'))collected.push(...parseTreasuryHistory(xml,now()));
        }
        const rows=[...new Map(collected.map(row=>[row.date,row])).values()].sort((a,b)=>a.date.localeCompare(b.date)).filter(row=>row.date>=addDays(marketDay(now()),-370));
        if(!rows.length)throw new Error('Treasury history unavailable.');
        return {points:rows,quote:treasuryQuote(rows)};
      });
      if(!window||!data.points)return markAge({...data,symbol,timeframe:'D'});
      const page=chartWindow(data.points,window,row=>Date.parse(row.date));
      return markAge({...data,points:page.display,history:page.history,symbol,timeframe:'D'});
    }
    const asset=resolveSymbol(symbol),[interval,range]=FRAMES[frame];
    const raw=await chartHistory(asset,interval,range);
    if(!raw.payload)return raw;
    try{
      if(closedOnly){
        const quote=parseYahoo(raw.payload,asset,now());
        const cutoff=Math.min(now(),Date.parse(raw.fetchedAt)-(asset.delayMinutes||0)*60000,Date.parse(quote.observedAt));
        const candles=parseCandles(raw.payload,asset,frame,cutoff,{full:true,strictTime:true}).filter(row=>row.complete&&(frame!=='W'||!row.partial)).slice(-30);
        return markAge({status:raw.status,message:raw.message,fetchedAt:raw.fetchedAt,quote,candles,symbol,timeframe:frame});
      }
      const quote=parseYahoo(raw.payload,asset,now());
      const cutoff=withEvidence?Math.min(now(),Date.parse(raw.fetchedAt)-(asset.delayMinutes||0)*60000,Date.parse(quote.observedAt)):now();
      const options={full:true,strictTime:withEvidence};
      const rows=parseCandles(raw.payload,asset,frame,cutoff,options),sourceRows=frame==='4h'?parseCandles(raw.payload,asset,'1h',cutoff,options):rows;
      const dailyRaw=interval==='1d'?raw:await chartHistory(asset,'1d','5y');
      let dailyRows=[],dailyStatus=dailyRaw.status;
      try{dailyRows=parseCandles(dailyRaw.payload,asset,'D',cutoff,options);if(quoteIsOld(parseYahoo(dailyRaw.payload,asset,now()),now()))dailyStatus='stale';}catch{dailyStatus='unavailable';}
      const page=chartWindow(rows,window,row=>row.timestamp*1000);
      const display=page.display||rows.slice(-FRAMES[frame][2]);
      const indicators=chartIndicators({rows:page.rows,sourceRows,dailyRows,frame,now:cutoff,limit:display.length,kind:asset.kind,dailyStatus,dailyFetchedAt:dailyRaw.fetchedAt});
      const candles=withEvidence?display:display.map(({timestamp,date,ohlc,volume,partial})=>({timestamp,date,ohlc,volume,partial}));
      return markAge({status:raw.status,message:raw.message,fetchedAt:raw.fetchedAt,quote,candles,indicators,symbol,timeframe:frame,
        ...(withEvidence&&{provider:quote.provider,observedThrough:new Date(cutoff).toISOString(),history:page.history,
          ...(window?.summarize&&{completedHistory:completedChartHistory(page.rows,frame)}),coverage:chartCoverage(sourceRows,cutoff,frame==='4h'?'1h':frame)})});
    }catch{return unavailable('Chart history unavailable from Yahoo.');}
  }
  async function levelHistory(symbol,frame,from){
    if(!supportsLevelHistory(symbol,frame)||!validDay(from))return unavailable('Unsupported level confirmation request.');
    const asset=resolveSymbol(symbol),[interval,range]=FRAMES[frame];
    const raw=await get(`history:${asset.symbol}:${interval}:${range}`,60000,async()=>({payload:JSON.parse(await request(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.symbol)}?interval=${interval}&range=${range}&includePrePost=false`))}));
    if(!raw.payload)return raw;
    try{
      const quote=parseYahoo(raw.payload,asset,now());
      // A delayed or cached developing bar cannot become confirmed just through elapsed wall time.
      const cutoff=Math.min(now(),Date.parse(raw.fetchedAt)-(asset.delayMinutes||0)*60000,Date.parse(quote.observedAt)+1000);
      const rows=parseCandles(raw.payload,asset,frame,cutoff,{full:true});
      const covered=rows[0].sessionDate<=from&&(frame==='D'||rows[0].sessionDate<from||rows[0].timestamp===rows[0].start);
      const bars=rows.filter(row=>row.complete&&row.sessionDate>=from).map(row=>({timestamp:row.timestamp,end:row.end,sessionDate:row.sessionDate,low:row.ohlc[2],high:row.ohlc[3],close:row.ohlc[1],closed:true}));
      const result={status:covered?raw.status:'insufficient',message:covered?raw.message:'Source history does not reach the start of this level sheet. Imported roles shown.',fetchedAt:raw.fetchedAt,symbol,timeframe:frame,from,quote,bars:covered?bars:[],through:covered?(bars.at(-1)?.end??null):null};
      return covered?markAge(result):result;
    }catch{return unavailable('Closed-candle history unavailable. Imported roles shown.');}
  }
  async function recoverSetupBars(asset,quote,missing,session,step,cutoff){
    const raw=await chartHistory(asset,'1m','1d');
    if(raw.status!=='ok')return [];
    try{
      const reading=parseYahoo(raw.payload,asset,now());
      if(resultOf(raw.payload,asset).meta.dataGranularity!=='1m'||reading.sessionDate!==session.date||
        !quote.exchangeName||reading.exchangeName!==quote.exchangeName||reading.instrumentType!==quote.instrumentType||
        reading.currency!=='USD'||quote.currency!==reading.currency)return [];
      const minuteCutoff=Math.min(cutoff,Date.parse(raw.fetchedAt),Date.parse(reading.observedAt));
      const minutes=parseCandles(raw.payload,asset,'1m',minuteCutoff,{full:true,strictTime:true});
      return rebuildSetupBars(minutes,missing,session,step);
    }catch{return [];}
  }
  function setupDailyHistory(asset){
    return chartHistory(asset,'1d','5y',3600000);
  }
  function finishSetup(base,coverage,through,rows,sourceRows,frame,asset,cutoff,dailyRaw,status){
    let dailyRows=[],dailyStatus=dailyRaw.status;
    try{dailyRows=parseCandles(dailyRaw.payload,asset,'D',cutoff,{full:true,strictTime:true});}catch{dailyStatus='unavailable';}
    const complete=rows.filter(row=>row.complete),date=base.quote.sessionDate;
    const previous=complete.findLast(row=>row.sessionDate<date);
    const indicators=chartIndicators({rows:complete,sourceRows:sourceRows.filter(r=>r.complete),dailyRows,frame,now:cutoff,dailyStatus,dailyFetchedAt:dailyRaw.fetchedAt,kind:'equity'});
    const bars=complete.flatMap((row,i)=>row===previous||row.sessionDate===date?[{timestamp:row.timestamp,end:row.end,sessionDate:row.sessionDate,open:row.ohlc[0],close:row.ohlc[1],low:row.ohlc[2],high:row.ohlc[3],volume:row.volume,closed:true,indicators:Object.fromEntries(Object.entries(indicators.series).map(([key,values])=>[key,values[i]??null]))}]:[]);
    return {...base,status:status.status,message:status.message,coverage,bars,dailyStatus,dailyProvider:'Yahoo Finance',through};
  }
  async function ibkrSetupHistory(symbol,frame,from,asset,readLive){
    const longer=frame==='4h'||frame==='1h',sourceFrame=longer?'30m':frame;
    if(!await readLive(symbol,sourceFrame))return null;
    const daily=await setupDailyHistory(asset);
    // Recheck the stream and listing after daily context loads, including reconnects.
    const live=await readLive(symbol,sourceFrame),quote=live?.quote,at=now();
    if(quote?.provider!=='IBKR'||!quote.live||quote.sessionType!=='regular'||quote.kind!=='equity'||
      quote.providerSymbol!==symbol.split(':').at(-1)||quote.currency!=='USD'||!validNumber(quote.price)||quote.price<=0||
      quote.sessionDate!==from||marketDay(at)!==from)return null;
    const lastTrade=Date.parse(quote.observedAt),day=tradingDay(from);
    if(day.kind!=='session'||!validNumber(lastTrade)||lastTrade>at+1000||at-lastTrade>30_000||
      !validNumber(live.observedAt)||live.observedAt>at||at-live.observedAt>30_000)return null;
    const session={date:from,open:Date.parse(day.open)/1000,close:Date.parse(day.close)/1000};
    if(at<session.open*1000||at>=session.close*1000||lastTrade<session.open*1000)return null;
    const cutoff=Math.min(at,lastTrade);
    const closed=live.rows.filter(r=>r.complete&&r.end*1000<=cutoff&&r.end*1000<=live.observedAt);
    const hours=longer?aggregateClosedSetupBars(closed,3600):closed;
    const rows=frame==='4h'?aggregateClosedSetupBars(hours,14400):hours;
    const step=frame==='4h'?14400:sourceBarSeconds[frame],slots=setupCoverage(rows,session,step,cutoff/1000);
    if(slots.missing.length)return null;
    const coverage={expected:slots.expected,received:slots.expected,firstMissing:null,recovered:0,firstClose:Math.min(session.open+step,session.close)};
    const base={symbol,timeframe:frame,from,provider:'IBKR',quote,fetchedAt:new Date(live.observedAt).toISOString()};
    if(!slots.expected)return {...base,status:'ok',coverage,bars:[],through:null};
    const result=finishSetup(base,coverage,slots.through,rows,hours,frame,asset,cutoff,daily,{status:'ok'});
    // An incomplete warm-up or missing session volume cannot confirm an IBKR setup.
    const current=result.bars.at(-1)?.indicators;
    return current&&[current.ema9,current.ema21,current.vwap].every(validNumber)?result:null;
  }
  async function setupHistory(symbol,frame,from,readLive){
    if(!supportsSetup(symbol,frame)||!validDay(from))return unavailable('Unsupported setup request.');
    const asset=resolveSymbol(symbol),[interval,range]=FRAMES[frame];
    const preferLive=!!readLive&&frame!=='D'&&from===marketDay(now());
    if(preferLive){
      try{
        const live=await ibkrSetupHistory(symbol,frame,from,asset,readLive);
        if(live)return live;
      }catch{/* The Yahoo path independently verifies the full session. */}
    }
    const source={provider:'Yahoo Finance',liveFallback:preferLive};
    const raw=await chartHistory(asset,interval,range);
    if(!raw.payload)return {...raw,...source,symbol,timeframe:frame,from};
    try{
      const quote=parseYahoo(raw.payload,asset,now()),day=tradingDay(quote.sessionDate);
      const base={...source,symbol,timeframe:frame,from,quote,fetchedAt:raw.fetchedAt};
      const granularity=raw.payload.chart.result[0].meta.dataGranularity;
      if(granularity&&granularity!==interval&&!(interval==='1h'&&granularity==='60m'))throw Error('Unexpected setup interval.');
      if(day.kind!=='session')return {...base,status:'unavailable',message:'Regular-session hours are unavailable for the quote date.',bars:[],through:null};
      const session={date:quote.sessionDate,open:Date.parse(day.open)/1000,close:Date.parse(day.close)/1000};
      const sourceStep=sourceBarSeconds[frame]??(session.close-session.open),step=frame==='4h'?14400:sourceStep;
      const cutoff=Math.min(now(),Date.parse(raw.fetchedAt),Date.parse(quote.observedAt));
      const options={full:true,strictTime:true};
      const sourceFrame=frame==='4h'?'1h':frame;
      let sourceRows=parseCandles(raw.payload,asset,sourceFrame,cutoff,{...options,allowEmpty:true})
        .filter(row=>row.sessionDate!==session.date||frame==='D'||(row.start===session.open&&row.sessionEnd===session.close));
      let rows=frame==='4h'?aggregateCandles(sourceRows,frame,cutoff):sourceRows;
      let slots=setupCoverage(rows,session,step,cutoff/1000);
      const originallyMissing=slots.missing.length;
      if(originallyMissing&&frame!=='D'&&raw.status==='ok'&&from===session.date&&!quoteIsOld(quote,now())){
        // Recover only closed slots. For 4h rebuild the underlying hourly series too, so VWAP uses the same bars.
        const missingSource=frame==='4h'?setupCoverage(sourceRows,session,sourceStep,slots.through).missing:slots.missing;
        const recovered=await recoverSetupBars(asset,quote,missingSource,session,sourceStep,cutoff);
        if(recovered.length){
          const replacements=new Map(sourceRows.map(row=>[row.timestamp,row]));
          for(const row of recovered)replacements.set(row.timestamp,row);
          sourceRows=[...replacements.values()].sort((a,b)=>a.timestamp-b.timestamp);
          rows=frame==='4h'?aggregateCandles(sourceRows,frame,cutoff):sourceRows;
          slots=setupCoverage(rows,session,step,cutoff/1000);
        }
      }
      const coverage={expected:slots.expected,received:slots.expected-slots.missing.length,firstMissing:slots.missing[0]??null,
        recovered:originallyMissing-slots.missing.length,firstClose:Math.min(session.open+step,session.close)};
      if(slots.missing.length)return {...base,status:'insufficient',coverage,bars:[],through:null,
        message:`Yahoo supplied ${coverage.received} of ${coverage.expected} closed ${frame} candles. Confirmation will retry automatically.`};
      if(!slots.expected)return markAge({...base,status:raw.status,message:raw.message,coverage,bars:[],through:null});
      const dailyRaw=interval==='1d'?raw:await setupDailyHistory(asset);
      return markAge(finishSetup(base,coverage,slots.through,rows,sourceRows,frame,asset,cutoff,dailyRaw,raw));
    }catch{return {...unavailable('Setup candles unavailable. Retrying automatically.'),...source,symbol,timeframe:frame,from};}
  }
  async function intraday(symbol){
    const base={symbol,provider:'Yahoo Finance',timeframe:'5m'};
    if(!supportsSetup(symbol,'5m'))return {...base,...unavailable('Unsupported listing.')};
    const asset=resolveSymbol(symbol),raw=await chartHistory(asset,'5m','1mo');
    if(!raw.payload)return {...raw,...base};
    try{
      const meta=resultOf(raw.payload,asset).meta;
      if(meta.currency!=='USD'||meta.dataGranularity!=='5m'||!validNumber(meta.regularMarketTime))throw Error();
      const through=Math.min(now(),Date.parse(raw.fetchedAt),meta.regularMarketTime*1000);
      const candles=parseCandles(raw.payload,asset,'5m',through,{full:true,strictTime:true})
        .filter(c=>c.complete&&!c.partial).slice(-2000);
      return {...base,status:raw.status,fetchedAt:raw.fetchedAt,observedThrough:through/1000,candles};
    }catch{return {...base,...unavailable('No verified five-minute history.')};}
  }
  async function tradeHistory(symbol,frame,from,to,extended=false){
    if(!validTradeHistory(symbol,frame,from,to)||from>marketDay(now())||to>marketDay(now()))return unavailable('Choose a supported U.S. listing and a past/current date range of at most 31 days.');
    const asset=resolveSymbol(symbol),period1=Date.parse(exchangeInstant(from,0))/1000,period2=Date.parse(exchangeInstant(addDays(to,1),0))/1000;
    const raw=await get(`trade-history:${asset.symbol}:${frame}:${from}:${to}${extended?':extended':''}`,to<marketDay(now())?3600000:60000,async()=>{
      const payload=JSON.parse(await request(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.symbol)}?interval=${frame}&period1=${period1}&period2=${period2}&includePrePost=${extended}`));
      const result=resultOf(payload,asset);
      if(result.meta.currency!=='USD')throw Error('A USD listing is required.');
      // Validate before caching so malformed or unrelated responses cannot replace usable history.
      parseCandles(payload,asset,frame,now(),{full:true,extended});
      return {payload};
    });
    if(!raw.payload)return {...raw,message:'Historical candles are unavailable from Yahoo for these dates. Intraday history may no longer be retained.',symbol,timeframe:frame,from,to};
    try{
      const meta=resultOf(raw.payload,asset).meta;
      if(!validNumber(meta.regularMarketTime))throw Error();
      const fetchedAt=Math.min(now(),Date.parse(raw.fetchedAt));
      const latestExtended=extended?parseCandles(raw.payload,asset,frame,fetchedAt,{full:true,extended})
        .findLast(c=>c.sessionType!=='regular'&&c.timestamp*1000<=fetchedAt)?.timestamp:undefined;
      const cutoff=Math.min(fetchedAt,Math.max(meta.regularMarketTime,latestExtended??0)*1000);
      const candles=parseCandles(raw.payload,asset,frame,cutoff,{full:true,extended}).filter(c=>c.sessionDate>=from&&c.sessionDate<=to&&c.timestamp*1000<=cutoff);
      if(!candles.length)throw Error();
      const dailyRaw=await get(`history:${asset.symbol}:1d:5y`,3600000,async()=>({payload:JSON.parse(await request(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.symbol)}?interval=1d&range=5y&includePrePost=false`))}));
      let dailyRows=[],dailyStatus=dailyRaw.status;
      try{dailyRows=parseCandles(dailyRaw.payload,asset,'D',cutoff,{full:true});}catch{dailyStatus='unavailable';}
      const indicators=chartIndicators({rows:candles,dailyRows,frame,now:cutoff,dailyStatus,dailyFetchedAt:dailyRaw.fetchedAt,kind:'equity'});
      return {status:raw.status,message:raw.message,provider:'Yahoo Finance',symbol,timeframe:frame,from,to,currency:'USD',fetchedAt:raw.fetchedAt,observedThrough:cutoff/1000,candles,indicators};
    }catch{return {...unavailable('No valid historical candles cover these trade dates.'),symbol,timeframe:frame,from,to};}
  }

  async function cfdStockHistory({symbol,name,currency,entryAt,exitAt,extended}){
    const missing=message=>unavailable(message);
    if(currency!=='USD'||!/^[A-Z][A-Z0-9.]{0,9}$/.test(symbol)||!name){
      return missing('Stock candles are unavailable for this CFD instrument.');
    }
    const today=marketDay(now()),from=marketDay(entryAt),to=marketDay(exitAt);
    if(from>to||to>today)return missing('The saved trade dates are outside the available stock history.');
    const asset={symbol:symbol.replaceAll('.','-'),kind:'equity'};
    const base=`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.symbol)}`;
    const daily=await get(`cfd-history:${asset.symbol}:daily`,3600000,async()=>({
      payload:JSON.parse(await request(base+'?interval=1d&range=5y&events=splits&includePrePost=false')),
    }));
    if(!daily.payload)return missing('Stock price history is currently unavailable from Yahoo Finance.');
    try{
      const result=resultOf(daily.payload,asset);
      if(result.meta.dataGranularity!=='1d'||!cfdStockIdentity(result,name))return missing('Yahoo Finance could not verify the same underlying U.S. listing.');
      const splits=yahooSplits(result);
      const splitSinceEntry=splits.some(split=>split.at>=Date.parse(exchangeInstant(from,0)));
      const dailyThrough=Math.min(now(),Date.parse(daily.fetchedAt));
      // Long holds use daily coverage. Avoid mixing split-adjusted intraday prices
      // with the broker's original share basis across a stock split.
      if(!splitSinceEntry&&to<=addDays(from,30)){
        const frames=from>=addDays(today,-59)?['2m','1h']:from>=addDays(today,-729)?['1h']:[];
        const period1=Date.parse(exchangeInstant(from,0))/1000,period2=Date.parse(exchangeInstant(addDays(to,1),0))/1000;
        for(const frame of frames){
          const interval=frame==='1h'?'60m':frame;
          const raw=await get(`cfd-history:${asset.symbol}:${frame}:${from}:${to}:${extended}`,3600000,async()=>{
            const payload=JSON.parse(await request(base+`?interval=${interval}&period1=${period1}&period2=${period2}&includePrePost=${extended}`));
            parseCandles(payload,asset,frame,now(),{full:true,extended});
            return {payload};
          });
          if(!raw.payload)continue;
          const intraday=resultOf(raw.payload,asset),meta=intraday.meta;
          if(!cfdStockIdentity(intraday,name)||![frame,interval].includes(meta.dataGranularity)||meta.exchangeName!==result.meta.exchangeName||
            !validNumber(meta.regularMarketTime))continue;
          const observedThrough=Math.min(now(),Date.parse(raw.fetchedAt));
          const cutoff=extended?observedThrough:Math.min(observedThrough,meta.regularMarketTime*1000);
          const candles=parseCandles(raw.payload,asset,frame,cutoff,{full:true,extended}).filter(bar=>bar.sessionDate>=from&&bar.sessionDate<=to&&bar.timestamp*1000<=cutoff);
          if(candles.length)return {status:raw.status,provider:'Yahoo Finance',symbol,currency,timeframe:frame,candles,observedThrough:cutoff/1000,extended};
        }
      }
      const candles=parseCandles(daily.payload,asset,'D',dailyThrough,{full:true})
        .filter(bar=>bar.sessionDate>=addDays(from,-5)&&bar.sessionDate<=addDays(to,5)&&bar.complete)
        .map(bar=>{
          const ratio=splits.filter(split=>split.at>bar.timestamp*1000).reduce((value,split)=>value*split.ratio,1);
          return {...bar,ohlc:bar.ohlc.map(value=>value*ratio)};
        });
      if(!candles.some(bar=>bar.sessionDate>=from&&bar.sessionDate<=to))return missing('Yahoo Finance has no verified stock candles for these trade dates.');
      return {status:daily.status,provider:'Yahoo Finance',symbol,currency,timeframe:'D',candles,observedThrough:dailyThrough/1000,extended:false};
    }catch{return missing('The underlying stock history could not be verified for these trade dates.');}
  }
  return {quote,listedEquity,chart,livePrimaryChart,priceHistory,portfolioPrices,benchmarkPrices,levelHistory,setupHistory,intraday,tradeHistory,cfdStockHistory};
}
let sharedMarket;
export const defaultMarketService=()=>sharedMarket??=createMarketService({cachePath:new URL('../.cache/market-data.json',import.meta.url).pathname});

export function withCurrentQuotes(service,readLive,now=Date.now){
  async function quotes(keys,{regularReference=false,overview=false}={}){
    const live=readLive(keys);
    const missing=keys.filter(key=>!live[key]?.quote?.live);
    const fallback=await Promise.all(missing.map(key=>service.quote(key)));
    // A Yahoo request can outlast a TWS reconnect or the last live trade.
    const current=missing.length?readLive(keys):live;
    const yahoo=new Map(missing.map((key,index)=>[key,fallback[index]]));
    const fetchedAt=new Date(now()).toISOString();
    return Object.fromEntries(await Promise.all(keys.map(async key=>{
      const item=current[key];
      if(item?.quote?.live){
        const quote=item.quote;
        if((regularReference||overview&&['SPY','QQQ'].includes(key))&&quote.kind==='equity'&&['pre','post'].includes(quote.sessionType)){
          const fallback=yahoo.get(key)??await service.quote(key);
          const source=fallback.quote;
          const reference=source?.sessionType==='regular'?source:source?.regularReference;
          if(fallback.status==='ok'&&Number.isFinite(reference?.changePercent)){
            const {price,observedAt,sessionDate,changePercent}=reference;
            return [key,{...item,fetchedAt,quote:{...quote,regularReference:{price,observedAt,sessionDate,changePercent,provider:source.provider}}}];
          }
        }
        return [key,{...item,fetchedAt}];
      }
      const reading=yahoo.get(key)??await service.quote(key);
      return [key,item?{...reading,liveFallback:item.message,...(!reading.quote&&{message:item.message||reading.message})}:reading];
    })));
  }
  return {...service,quotes,quote:async key=>(await quotes([key]))[key]};
}

export function withIbkrMarket(service,bridge){
  return {...withCurrentQuotes(service,bridge.readQuotes),
    setupHistory:(symbol,frame,from)=>service.setupHistory(symbol,frame,from,bridge.setupBars)};
}

export async function currentMarketChart(service,symbol,frame,{readPrimaryChart,withEvidence=false,window}={}){
  if(!supportsChart(symbol,frame))return unavailable('This listing or interval has no supported chart feed.');
  if(readPrimaryChart&&frame==='2m'&&['SPY','QQQ'].includes(symbol)){
    const live=await service.livePrimaryChart(symbol,readPrimaryChart,{withEvidence,...(window&&{window})});
    if(live)return live;
    return {...await service.chart(symbol,frame,{withEvidence,...(window&&{window})}),liveFallback:true};
  }
  return service.chart(symbol,frame,{withEvidence,...(window&&{window})});
}

export function marketDataMiddleware(service=defaultMarketService(),{readPrimaryChart,capture}={}){
  return async(req,res,next)=>{
    const url=new URL(req.url,'http://localhost');if(!url.pathname.startsWith('/api/market/'))return next();
    res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    const send=(status,value)=>{res.statusCode=status;res.end(JSON.stringify(value));};
    if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{message:'Use GET.'});}
    if(url.pathname==='/api/market/quotes'){
      const keys=[...new Set((url.searchParams.get('symbols')||'').split(','))];
      if(keys.length>8||keys.some(k=>!k||k.length>32||!/^[A-Z0-9:.!_-]+$/.test(k)))return send(400,{message:'Request 1–8 instrument identifiers.'});
      const quotes=service.quotes?await service.quotes(keys,{regularReference:url.searchParams.get('view')==='sectors',overview:url.searchParams.get('view')==='overview'}):Object.fromEntries(await Promise.all(keys.map(async key=>[key,await service.quote(key)])));
      return send(200,{quotes});
    }
    if(url.pathname==='/api/market/price-history'){
      const symbol=url.searchParams.get('symbol'),range=url.searchParams.get('range');
      if(!supportsPriceHistory(symbol,range))return send(400,{message:'Choose a supported stock and period.'});
      return send(200,await service.priceHistory(symbol,range));
    }
    if(url.pathname==='/api/market/chart'){
      const symbol=url.searchParams.get('symbol'),frame=url.searchParams.get('interval');
      if(!supportsChart(symbol,frame))return send(400,{message:'Choose a supported chart and interval. U.S. 2Y history is daily only.'});
      return send(200,await currentMarketChart(service,symbol,frame,{withEvidence:frame==='D'&&url.searchParams.get('view')==='history',readPrimaryChart:url.searchParams.get('view')==='overview'?readPrimaryChart:undefined}));
    }
    if(url.pathname==='/api/market/intraday'){
      const symbol=url.searchParams.get('symbol');
      if(!supportsSetup(symbol,'5m'))return send(400,{message:'Choose a supported U.S. listing.'});
      return send(200,await service.intraday(symbol));
    }
    if(url.pathname==='/api/market/trade-history'){
      const symbol=url.searchParams.get('symbol'),frame=url.searchParams.get('interval'),from=url.searchParams.get('from'),to=url.searchParams.get('to');
      const session=url.searchParams.get('session');
      if(session!==null&&session!=='extended')return send(400,{message:'Choose regular or extended trade history.'});
      if(!validTradeHistory(symbol,frame,from,to))return send(400,{message:'Choose a U.S. stock/fund, 2m/5m/15m candles and a date range of at most 31 days.'});
      const history=await service.tradeHistory(symbol,frame,from,to,session==='extended');
      const day=url.searchParams.get('reviewDay');
      if(capture&&frame==='2m'&&!session&&validDay(day)&&day>=from&&day<=to){
        try{return send(200,{...history,evidence:capture(history,symbol,day,{includeExits:url.searchParams.get('exitReview')==='1'})});}
        catch{return send(200,{...history,evidenceUnavailable:true});}
      }
      return send(200,history);
    }
    if(url.pathname==='/api/market/level-history'){
      const symbol=url.searchParams.get('symbol'),frame=url.searchParams.get('interval'),from=url.searchParams.get('from');
      if(!supportsLevelHistory(symbol,frame)||!validDay(from))return send(400,{message:'Choose a supported instrument, level timeframe and sheet date.'});
      return send(200,await service.levelHistory(symbol,frame,from));
    }
    if(url.pathname==='/api/market/setup'){
      const symbol=url.searchParams.get('symbol'),frame=url.searchParams.get('interval'),from=url.searchParams.get('from');
      if(!supportsSetup(symbol,frame)||!validDay(from))return send(400,{message:'Choose a supported U.S. listing, setup interval and sheet date.'});
      return send(200,await service.setupHistory(symbol,frame,from));
    }
    return send(404,{message:'Unknown market data route.'});
  };
}
