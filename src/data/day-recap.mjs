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

export function recapResults(day,workspace,synced){
  const groups=new Map();
  for(const [source,trades] of [['Workspace',workspace],['IBKR sync',synced]]){
    for(const trade of trades){
      if(!trade.exitAt||marketDay(trade.exitAt)!==day)continue;
      const {firm,account}=trade;
      const key=JSON.stringify([source,firm,account]);
      if(!groups.has(key))groups.set(key,{key,source,firm,account,trades:[]});
      groups.get(key).trades.push(trade);
    }
  }
  return [...groups.values()].map(({trades,...group})=>({...group,stats:journalStats(trades)}));
}
