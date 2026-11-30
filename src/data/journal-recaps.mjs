import {addDays} from './calendar.mjs';
import {journalPeriodRange,REVIEW_ITEMS} from './journal.mjs';
import {groupReport,reportSeries,summarizeReport} from './journal-reports.mjs';

function weekStart(day){
  return addDays(day,-new Date(day+'T12:00:00Z').getUTCDay());
}

export function journalRecaps(rows,range,today){
  const periods=new Map();
  const imports=[];
  for(const row of rows){
    const week=weekStart(row.day),month=row.day.slice(0,7);
    for(const [kind,key] of [['weekly',week],['monthly',month]]){
      const id=kind+'-'+key;
      if(!periods.has(id)){
        const dates=kind==='weekly'?{from:week,to:addDays(week,6)}:journalPeriodRange(month,today);
        const from=range.from&&range.from>dates.from?range.from:dates.from;
        const to=range.to&&range.to<dates.to?range.to:dates.to;
        periods.set(id,{id,kind,from,to,partial:from!==dates.from||to!==dates.to||today<dates.to,rows:[]});
      }
      periods.get(id).rows.push(row);
    }
    if(row.trade.source==='import'||row.trade.source==='screenshot')imports.push(row);
  }
  const ordered=[...periods.values()].sort((a,b)=>b.to.localeCompare(a.to)||a.kind.localeCompare(b.kind)||b.from.localeCompare(a.from));
  if(imports.length)ordered.unshift({id:'import',kind:'import',from:imports[0].day,to:imports.at(-1).day,partial:false,rows:imports});
  return ordered;
}

export function recapInsights(rows,basis){
  const summary=summarizeReport(rows,basis);
  const curve=reportSeries(groupReport(rows,'day',basis),basis);
  const weekdays=groupReport(rows,'weekday',basis);
  const ranked=weekdays.filter(row=>row.total!==null).sort((a,b)=>b.total-a.total);
  const {win,loss}=rows.reduce((result,row)=>{
    const value=row[basis];
    if(value>0&&(!result.win||value>result.win[basis]))result.win=row;
    if(value<0&&(!result.loss||value<result.loss[basis]))result.loss=row;
    return result;
  },{win:null,loss:null});
  const tags=new Map();
  for(const {trade} of rows){
    for(const tag of new Set(trade.tags))tags.set(tag,(tags.get(tag)||0)+1);
  }
  const checks=REVIEW_ITEMS.map(([id,label])=>{
    const rated=rows.filter(({trade})=>typeof trade.review?.[id]==='boolean');
    return {id,label,count:rated.length,missed:rated.filter(({trade})=>trade.review[id]===false).length};
  });
  const notes=rows.filter(({trade})=>trade.notes?.trim()).reverse();
  const drawdown=summary.total===null?null:curve.reduce((min,point)=>Math.min(min,point.drawdown),0);
  return {summary,curve,weekdays,ranked,win,loss,checks,notes,drawdown,
    tags:[...tags].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))};
}
