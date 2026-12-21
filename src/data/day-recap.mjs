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

export function riskLimits(value){
  const loss=value?.loss,closes=value?.closes;
  return {
    loss:Number.isFinite(loss)&&loss>=0.01&&loss<=1e9&&Number(loss.toFixed(2))===loss?loss:null,
    closes:Number.isInteger(closes)&&closes>0&&closes<=100000?closes:null
  };
}

export function dailyRisk(stats,limits){
  const {loss,closes}=riskLimits(limits);
  const low=stats.net===null?null:stats.exits.reduce((n,p)=>Math.min(n,p.cumulativeNet),0);
  return {
    low,
    hit:loss===null||low===null?null:low<=-loss,
    distance:loss===null||low===null?null:Number((loss+stats.net).toFixed(2)),
    closeLimit:closes===null?null:stats.closed>=closes
  };
}

export function ruleLimits(value){
  const count=(n,max)=>Number.isInteger(n)&&n>=1&&n<=max?n:null;
  return {...riskLimits(value),entries:count(value?.entries,100000),
    streak:count(value?.streak,100000),cooldown:count(value?.cooldown,1440)};
}

// Count an opening execution only once across FIFO allocations. Aggregate
// simultaneous exits before comparing net results to avoid arbitrary ordering.
export function ruleGroups(day,workspace,synced){
  const entered=t=>!!t.entryAt&&marketDay(t.entryAt)===day;
  const closed=t=>!!t.exitAt&&marketDay(t.exitAt)===day;
  return journalAccounts(workspace,synced,t=>entered(t)||closed(t)).map(({trades,...group})=>{
    const stats=journalStats(trades.filter(closed));
    const entries=new Set(trades.filter(entered).map(t=>t.entryExecutionId||t.id||t)).size;
    let streak=0,lastLossAt=null,previous=0;
    for(const point of stats.exits){
      if(point.cumulativeNet===null){streak=null;lastLossAt=null;break;}
      if(point.cumulativeNet<previous){
        streak++;lastLossAt=Date.parse(point.at);
      }else streak=0;
      previous=point.cumulativeNet;
    }
    return {...group,stats:{...stats,entries,streak,lastLossAt}};
  });
}

export function reminders(stats,limits,now){
  const {entries,streak,cooldown}=ruleLimits(limits);
  const last=stats.lastLossAt;
  const until=cooldown&&Number.isFinite(last)&&last<=now?last+cooldown*60000:0;
  return {
    entryLimit:!!entries&&stats.entries>=entries,
    streakLimit:!!streak&&stats.streak>=streak,
    minutes:until>now&&marketDay(last)===marketDay(now)?Math.ceil((until-now)/60000):0
  };
}
