import {marketDay,addDays,validDay} from './calendar.mjs';
import {parseLevels} from './market.js';
import {tradingDay} from './market-session.mjs';
import {evaluateRetest} from './retests.mjs';
import {ema,sessionVwap} from './indicators.mjs';

// The trigger sees only the completed history prefix. Fill checks and costs
// use subsequent observations and never feed back into earlier signals.
export function testSession(history,day,instrument,rules,terms){
  const invalid=reason=>({day,reason});
  if(instrument?.futures||instrument?.sourceDate!==day||!instrument.zones?.some(z=>z.type!=='G'))return invalid('No same-day levels');
  if(!['ok','stale'].includes(history?.status)||history.timeframe!=='2m'||!history.candles?.length)return invalid('No matching 2m history');
  const schedule=tradingDay(day),start=Date.parse(schedule.open)/1000,end=Date.parse(schedule.close)/1000;
  if(schedule.kind!=='session'||!(history.observedThrough>=end))return invalid('Session incomplete');
  if(![terms.fee,terms.spread,terms.slip].every(n=>Number.isFinite(n)&&n>=0&&n<=100))return invalid('Check costs');
  const {quantity=1,maxGap=null,maxBars=0,volumePct=0,partial=false,slots=1}=terms;
  if(!Number.isInteger(slots)||slots<1||slots>5||typeof partial!=='boolean'||!Number.isSafeInteger(quantity)||quantity<1||quantity>10000||!Number.isInteger(maxBars)||maxBars<0||maxBars>195||
    !Number.isFinite(volumePct)||volumePct<0||volumePct>100||maxGap!==null&&(!Number.isFinite(maxGap)||maxGap<0))
    return invalid('Check fill limits');
  if(instrument.zones.length>80)return invalid('More than 80 zones');
  const warmup=addDays(day,-7);
  const rows=history.candles.filter(r=>r.sessionDate>=warmup&&r.complete===true&&!r.partial&&r.end<=end&&r.ohlc?.length===4&&r.ohlc.every(n=>Number.isFinite(n)&&n>0)&&r.ohlc[2]<=Math.min(r.ohlc[0],r.ohlc[1])&&r.ohlc[3]>=Math.max(r.ohlc[0],r.ohlc[1]))
    .sort((a,b)=>a.end-b.end);
  const today=rows.filter(r=>r.sessionDate===day);
  if(today.length!==(end-start)/120||today.some((r,i)=>r.start!==start||r.timestamp!==start+120*i||r.end!==r.timestamp+120))return invalid('Missing or repeated candles');
  if(rows.some((row,i)=>row.sessionDate>day||i&&rows[i-1].end>=row.end))return invalid('Inconsistent history');
  const closes=rows.map(r=>r.ohlc[1]),short=ema(closes,9),long=ema(closes,21),vw=sessionVwap(rows);
  const bars=rows.map(({timestamp,end,sessionDate,ohlc:[open,close,low,high]},i)=>({
    timestamp,end,sessionDate,open,close,low,high,closed:true,indicators:{ema9:short[i],ema21:long[i],vwap:vw[i]}
  }));
  const offset=bars.length-today.length;
  if(rules.ema&&offset<20||rules.vwap&&vw.slice(offset).some(v=>!Number.isFinite(v)))return invalid('Missing indicator history');
  const fills=[],skipped=[];
  let previous=0;
  for(let i=offset;i<bars.length-1;i++){
    const bar=bars[i];
    const result=evaluateRetest(instrument,day,{status:'ok',timeframe:'2m',through:bar.end,
      quote:{price:bar.close,sessionDate:day},bars:bars.slice(Math.max(0,offset-1),i+1)},bar.end*1000,{rules});
    if(result.stage!=='confirmed'||result.breakAt<=previous)continue;
    const out=maxBars?Math.min(i+maxBars,bars.length-1):bars.length-1;
    const entry=bars[i+1].open,exit=bars[out].close;
    previous=bar.end;
    if(slots>1&&fills.filter(fill=>fill.exitAt>bar.end).length>=slots){
      skipped.push({at:bar.end,reason:'Concurrent setup limit reached'});continue;
    }
    if(maxGap!==null&&Math.abs(entry-bar.close)>maxGap+1e-9){
      skipped.push({at:bar.end,reason:'Entry gap above limit'});continue;
    }
    // Use only the preceding, completed bar to estimate entry capacity.
    // Cancel any remainder. No scale-in or lookahead into the entry bar.
    const capacity=volumePct?Number.isFinite(rows[i].volume)?Math.floor(rows[i].volume*volumePct/100):0:quantity;
    const filled=Math.min(quantity,capacity);
    if(filled<1||!partial&&filled<quantity){
      skipped.push({at:bar.end,reason:'Insufficient prior volume'});continue;
    }
    const friction=terms.spread/2+terms.slip;
    if(entry<=friction&&result.direction==='bearish'){
      skipped.push({at:bar.end,reason:'Fill cost exceeds short entry price'});continue;
    }
    if(exit<=friction&&result.direction==='bullish')return invalid('Exit costs exceed price. Session omitted.');
    const costs=filled*(terms.spread+2*terms.slip)+2*terms.fee;
    const gross=(exit-entry)*(result.direction==='bullish'?1:-1)*filled;
    fills.push({direction:result.direction,at:bar.end,entry,exit,exitAt:bars[out].end,filled,requested:quantity,costs,gross,net:gross-costs});
    if(slots===1){previous=bars[out].end;i=out-1;}
  }
  if(!fills.length)return {...invalid(skipped.length?'No modeled fills':'No eligible confirmation'),skipped,fills};
  const sum=key=>fills.reduce((s,row)=>s+row[key],0);
  return {day,...fills[0],fills,skipped,costs:sum('costs'),net:sum('net'),gross:sum('gross')};
}

export function sampleDates(from,to,holdout,now=Date.now()){
  if(!validDay(from)||!validDay(to)||from>to||to>marketDay(now)||to>addDays(from,179))
    throw Error('Choose up to 180 calendar days through today.');
  const days=[];
  for(let day=from;day<=to;day=addDays(day,1)){
    const schedule=tradingDay(day);
    if(schedule.kind==='unknown')throw Error('The market calendar does not cover this period.');
    if(schedule.kind==='session'&&Date.parse(schedule.close)<=now)days.push(day);
  }
  if(!Number.isInteger(holdout)||holdout<1||holdout>=days.length)
    throw Error('Leave at least one closed session in each sample.');
  return {development:days.slice(0,-holdout),holdout:days.slice(-holdout)};
}

export function testInstrument(archive,day,symbol){
  if(archive?.day!==day)return null;
  const schedule=tradingDay(day);
  const version=archive.versions?.find(row=>row.date===day&&Date.parse(row.saved)<=Date.parse(schedule.open));
  if(!version)return null;
  try{
    const sheet=parseLevels(version.levelText,version.levelSourceDates);
    const item=sheet.instruments[symbol];
    if(sheet.date!==day||item?.sourceDate!==day||item.futures)return null;
    return {...item,version:version.id};
  }catch{return null;}
}

export function sampleUse(days,records,versions,held){
  const occupied=new Set(records.filter(r=>r.key.startsWith('sample-')).flatMap(r=>r.value.days?.split(',')||[]));
  const repeated=days.filter(day=>occupied.has(day));
  const newer=held&&versions.some(v=>v.id&&!(Date.parse(v.at)<=Date.parse(tradingDay(days[0]).open)));
  return {repeated,newer,eligible:held&&!newer&&!repeated.length};
}

export function optionReplay(history,trade){
  if(!['ok','archived','stale'].includes(history?.status)||!Array.isArray(history.candles))return [];
  const from=Date.parse(trade.entryAt)/1000,to=Math.min(history.observedThrough,trade.exitAt?Date.parse(trade.exitAt)/1000:Infinity);
  const rows=[];
  for(const c of history.candles){
    if(c.partial||!(c.timestamp>=from&&c.end<=to&&c.end<=c.observedThrough&&c.end===c.timestamp+60))continue;
    if(marketDay(c.timestamp*1000)>trade.expiration||c.ohlc?.length!==4||!c.ohlc.every(n=>Number.isFinite(n)&&n>0)||
       c.ohlc[2]>Math.min(c.ohlc[0],c.ohlc[1])||c.ohlc[3]<Math.max(c.ohlc[0],c.ohlc[1])||!(c.volume>0))continue;
    if(rows.length&&rows.at(-1).end>=c.end)return [];
    rows.push({...c,gap:rows.length>0&&rows.at(-1).end!==c.timestamp});
  }
  return rows;
}


// Keep every request within the provider's 31-day window. Each tested day
// sees at most the same seven days of EMA warm-up regardless of chunk.
export function historyWindows(days){
  const windows=[];
  for(const day of days){
    if(!validDay(day)||windows.length&&day<=windows.at(-1).to)throw Error('Invalid sample order.');
    if(!windows.length||day>addDays(windows.at(-1).from,30))
      windows.push({from:addDays(day,-7),to:day,days:[]});
    const current=windows.at(-1);
    current.days.push(day);current.to=day;
  }
  return windows;
}

export async function testWindows({days,selected,terms,listing,symbol,read,signal,progress}){
  const rows=[],sources=new Set();
  let cached=false,count=0;
  for(const chunk of historyWindows(days)){
    signal.throwIfAborted();
    const levels=new Map();
    for(const day of chunk.days){
      signal.throwIfAborted();
      progress?.(++count,days.length);
      try{
        const data=await read('/api/workspace/level-evidence?day='+day,signal);
        levels.set(day,testInstrument(data,day,symbol));
      }catch{signal.throwIfAborted();}
    }
    let history;
    if([...levels.values()].some(Boolean)){
      try{
        const query=new URLSearchParams({symbol:listing,interval:'2m',from:chunk.from,to:chunk.to});
        const data=await read('/api/market/trade-history?'+query,signal);
        if(data?.symbol===listing&&data.timeframe==='2m'&&['ok','stale'].includes(data.status)){
          history=data;
          sources.add(data.provider||'Historical candles');
          cached ||= data.status==='stale'||!!data.cached;
        }
      }catch{signal.throwIfAborted();}
    }
    for(const day of chunk.days){
      const item=levels.get(day);
      const reason=!levels.has(day)?'Level archive unavailable':!item?'No verified pre-open sheet':!history?'No verified 2m history':null;
      for(const version of selected){
        const test=reason?{day,reason}:testSession(history,day,item,version.rules,terms);
        rows.push({v:version.id,sheet:item?.version,provider:history?.provider,...test});
      }
    }
  }
  return {rows,source:[...sources].join(', ')||'No verified history',cached};
}

export function trialSummary(rows,selected){
  return selected.map(v=>{
    const evaluated=rows.filter(r=>r.v===v.id&&r.fills);
    const fills=evaluated.flatMap(r=>r.fills);
    return {id:v.id,days:evaluated.length,fills:fills.length,net:fills.reduce((s,f)=>s+f.net,0)};
  });
}
