import {marketDay,addDays} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';
import {journalStats} from './journal.mjs';

export function recapDate(now){
  const today=marketDay(now);
  for(let i=0;i<10;i++){
    const session=tradingDay(addDays(today,-i));
    if(session.kind==='session'&&Date.parse(session.open)<=now)return session.day;
  }
  return today;
}

export function journalAccounts(workspace,synced,include=()=>true){
  const groups=new Map();
  for(const [source,trades] of [['Workspace',workspace],['IBKR sync',synced]]){
    for(const trade of trades){
      if(!include(trade))continue;
      const {firm,account}=trade;
      const key=JSON.stringify([source,firm,account]);
      if(!groups.has(key))groups.set(key,{key,source,firm,account,trades:[]});
      groups.get(key).trades.push(trade);
    }
  }
  return [...groups.values()];
}

export function recapResults(day,workspace,synced){
  return journalAccounts(workspace,synced,t=>t.exitAt&&marketDay(t.exitAt)===day).map(({trades,...group})=>({...group,stats:journalStats(trades)}));
}

export function performanceMap(trades,day,days,timeZone,filter=''){
  const start=days?addDays(day,1-days):'';
  const stamp=new Intl.DateTimeFormat('en-US',{timeZone,weekday:'short',hour:'2-digit',hourCycle:'h23'});
  const groups=new Map(),tags=new Set(),hours=new Set(),selected=[];
  for(const trade of trades){
    if(!trade.exitAt)continue;
    const exit=marketDay(trade.exitAt);
    if(exit<start||exit>day)continue;
    const labels=trade.tags||[];
    for(const label of labels)tags.add(label);
    if(filter==='checks'&&!['break','retest','ema','vwap'].every(k=>trade.review?.[k]===true))continue;
    if(filter.startsWith('tag:')&&!labels.includes(filter.slice(4)))continue;
    const {weekday,hour}=Object.fromEntries(stamp.formatToParts(new Date(trade.entryAt)).map(p=>[p.type,p.value]));
    const key=weekday+hour;
    hours.add(hour);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(trade);
    selected.push(trade);
  }
  const summary=journalStats(selected),basis=summary.missingFees?'gross':'net';
  const cells=new Map();
  let max=0;
  for(const [key,rows] of groups){
    const result=journalStats(rows)[basis];
    max=Math.max(max,Math.abs(result));
    cells.set(key,{result,count:rows.length});
  }
  return {cells,max,hours:[...hours].sort(),tags:[...tags].sort(),total:summary[basis],count:selected.length,basis};
}
