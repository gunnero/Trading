import {addDays} from './calendar.mjs';
import {journalPeriodRange,money,REVIEW_ITEMS} from './journal.mjs';
import {journalEntryEvidence} from './journal-coach.mjs';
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

const checkActions={
  break:'whether a 2-minute candle closed beyond the full zone',
  retest:'which candle confirmed the retest, or whether you entered before confirmation',
  ema:'whether the 9/21 EMAs aligned with the trade direction',
  vwap:'where price was relative to session VWAP at entry',
};
const closeCount=count=>count+(count===1?' close':' closes');

function recapTakeaways(rows,basis,summary,checks,win,loss){
  const strengths=[],review=[];
  const entries=rows.map(({trade})=>journalEntryEvidence(trade));
  const followed=entries.filter(entry=>entry.group==='followed').length;
  const early=entries.filter(entry=>entry.early||entry.chased).length;
  const reviewed=rows.filter(({trade})=>REVIEW_ITEMS.some(([key])=>typeof trade.review?.[key]==='boolean')).length;
  const missed=checks.filter(check=>check.missed>0).sort((a,b)=>b.missed-a.missed||b.count-a.count)[0];
  const confirmed=checks.filter(check=>check.count>check.missed)
    .sort((a,b)=>(b.count-b.missed)-(a.count-a.missed)||b.count-a.count)[0];

  if(summary.total>0)strengths.push({
    title:'Positive '+basis+' result',
    text:money(summary.total)+' across '+closeCount(summary.count)+', with '+summary.wins+' winning and '+summary.losses+' losing.',
    section:win?'win':undefined,
  });
  else if(win)strengths.push({
    title:'A profitable close to revisit',
    text:win.trade.symbol+' closed at '+money(win[basis])+' '+basis+(summary.total===null?' among records with known P/L.':'.'),
    section:'win',
  });
  if(followed)strengths.push({title:'Entry rules followed',text:followed+' of '+closeCount(rows.length)+' had a Followed plan tag or all four entry checks confirmed, with no conflicting entry evidence.',section:'review'});
  else if(confirmed)strengths.push({
    title:'An entry check you confirmed',
    text:'“'+confirmed.label+'” was confirmed on '+(confirmed.count-confirmed.missed)+' of '+confirmed.count+' reviewed '+(confirmed.count===1?'close.':'closes.'),
    section:'review',
  });

  if(missed)review.push({
    title:'Most frequently missed entry check',
    text:'“'+missed.label+'” was marked missed on '+missed.missed+' of '+missed.count+' reviewed '+(missed.count===1?'close.':'closes.'),
    section:'review',
  });
  else if(early)review.push({title:'Early or chased entries',text:early+' of '+closeCount(rows.length)+' carried an Early entry or Chased entry tag.',section:'patterns'});

  if(summary.averageWin!==null&&summary.averageLoss!==null&&-summary.averageLoss>summary.averageWin)review.push({
    title:'Losses were larger on average',
    text:'The average losing close was '+money(summary.averageLoss)+' ('+closeCount(summary.losses)+'), compared with '+money(summary.averageWin)+' ('+closeCount(summary.wins)+') for winners.',
    section:'loss',
  });
  else if(loss)review.push({
    title:'Largest recorded loss',
    text:loss.trade.symbol+' closed at '+money(loss[basis])+' '+basis+(summary.total===null?' among records with known P/L.':'.'),
    section:'loss',
  });

  if(!review.length&&rows.length>reviewed)review.push({
    title:'Entry review coverage',
    text:reviewed+' of '+closeCount(rows.length)+' had at least one saved entry check. Reviewing the rest gives the next recap more evidence.',
    section:'review',
  });

  const next=missed
    ? {text:'In your next five trade reviews, record '+checkActions[missed.id]+'.',section:'review'}
    : early
      ? {text:'For your next five trade reviews, mark whether the entry was early, chased, or neither. Note what confirmed the entry.',section:'patterns'}
      : loss
        ? {text:'Open the largest recorded loss and note what triggered the entry and exit. Log those same two details on your next five closes.',section:'loss'}
        : {text:'For your next five closes, record the entry trigger and complete the four entry checks.',section:'review'};
  return {strengths,review,next};
}

export function recapInsights(rows,basis){
  const summary=summarizeReport(rows,basis);
  const curve=reportSeries(groupReport(rows,'day',basis),basis);
  const weekdays=groupReport(rows,'weekday',basis);
  const ranked=weekdays.filter(row=>row.total!==null).sort((a,b)=>b.total-a.total);
  const wins=rows.filter(row=>row[basis]>0).sort((a,b)=>b[basis]-a[basis]);
  const losses=rows.filter(row=>row[basis]<0).sort((a,b)=>a[basis]-b[basis]);
  const [win=null]=wins,[loss=null]=losses;
  const medianHold=median(rows.map(row=>row.seconds));
  const medianSize=median(rows.map(row=>row.trade.quantity));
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
  const entries=rows.map(({trade})=>journalEntryEvidence(trade));
  const patterns=[
    {label:'Followed entry rules',description:'Saved entry evidence met the plan-following criteria.',count:entries.filter(entry=>entry.group==='followed').length,tone:'strength'},
    {label:'Early or chased entry',description:'Saved tags included Early entry or Chased entry.',count:entries.filter(entry=>entry.early||entry.chased).length,tone:'improve'},
    {label:'Conflicting entry evidence',description:'Plan-following evidence was recorded alongside a missed check or an early or chased entry tag.',count:entries.filter(entry=>entry.group==='mixed').length,tone:'improve'},
    {label:'Held longer than the recap median',description:'Elapsed holding time for a matched record.',count:rows.filter(row=>row.seconds>medianHold).length,tone:'neutral'},
    {label:'Larger matched size',description:'More contracts than the recap median per matched record.',count:rows.filter(row=>row.trade.quantity>medianSize).length,tone:'neutral'},
  ].filter(pattern=>pattern.count>0).sort((a,b)=>b.count-a.count);
  return {summary,curve,weekdays,ranked,win,loss,wins,losses,medianHold,medianSize,checks,notes,drawdown,patterns,
    takeaways:recapTakeaways(rows,basis,summary,checks,win,loss),
    tags:[...tags].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))};
}

function median(values){
  if(!values.length)return null;
  const sorted=values.sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}

const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const entryWeekday=entry=>new Date(entry.slice(0,10)+'T12:00:00Z').getUTCDay();
function entryBucket(entry){
  const hour=entry.slice(11,13),minute=Number(entry.slice(14,16));
  return hour+':'+String(Math.floor(minute/15)*15).padStart(2,'0');
}

export function recapEntryTiming(rows,basis){
  return weekdays.map((label,day)=>{
    const selected=rows.filter(row=>entryWeekday(row.entry)===day);
    const byTime=new Map();
    for(const row of selected){
      const key=entryBucket(row.entry);
      if(!byTime.has(key))byTime.set(key,[]);
      byTime.get(key).push(row);
    }
    const times=[...byTime.keys()].sort().map(label=>({label,...summarizeReport(byTime.get(label),basis)}));
    return {label,...summarizeReport(selected,basis),times};
  });
}
