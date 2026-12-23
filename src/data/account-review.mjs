import {validDay} from './calendar.mjs';
import {portfolioHistoryListing} from './portfolio-listings.mjs';
import {starterSector} from './watchlist-sectors.mjs';
import {accountShock,accountGaps} from './account-scenarios.mjs';

export function accountSummary(snapshot){
  if(!snapshot)return null;
  const gaps=accountGaps(snapshot);
  const complete=[gaps.value,gaps.invested].every(n=>Number.isFinite(n)&&Math.abs(n)<=.01);
  const held=snapshot.holdings.filter(h=>h.quantity>0);
  const largest=complete&&snapshot.accountValue>0?held.slice().sort((a,b)=>b.value-a.value)[0]:null;
  return {held:held.length,complete,largest:largest?.ticker,
    weight:largest?largest.value*100/snapshot.accountValue:null,
    invested:complete&&snapshot.accountValue>0?snapshot.investmentsValue*100/snapshot.accountValue:null};
}

export function groupResults(snapshot,results,watchlist=[]){
  const positions=new Map((snapshot?.holdings||[]).map(h=>[h.ticker,h]));
  const groups=new Map();
  for(const row of results.rows){
    const held=positions.get(row.ticker);
    const current=held&&row.currency===snapshot.currency;
    const conflict=row.ambiguous||!!(current&&row.isin&&held.isin&&row.isin!==held.isin);
    const source=conflict?null:current?held:row;
    const listing=source&&portfolioHistoryListing(source,watchlist);
    const sector=(listing&&starterSector(listing))||(listing?.group==='FUND'?'Funds / ETFs':'Unclassified');
    const instrumentCurrency=source?.instrumentCurrency||'Unknown';
    const key=JSON.stringify([row.currency,instrumentCurrency,sector]);
    const group=groups.get(key)||{key,sector,currency:row.currency,instrumentCurrency,count:0,total:0,fx:0,foreign:0,covered:0,
      tickers:[],closedFx:0,foreignSales:0,fxSales:0,unknownPairs:0,pending:[],sales:0};
    group.count++;
    group.tickers.push(row.ticker);
    if(!Number.isFinite(row.total)||conflict)group.total=null;
    else if(group.total!==null)group.total+=row.total;
    if(current&&!conflict&&held.instrumentCurrency&&held.instrumentCurrency!==row.currency){
      group.foreign++;
      if(Number.isFinite(held.fxImpact)){group.fx+=held.fxImpact;group.covered++;}
    }
    group.sales+=row.sales||0;
    if(conflict){group.unknownPairs+=row.sales||0;}
    else{
      group.unknownPairs+=row.unknownPairs||0;
      group.foreignSales+=row.foreignSales||0;
      group.fxSales+=row.fxSales||0;
      group.closedFx+=row.closedFx||0;
      group.pending.push(...row.pending||[]);
    }
    groups.set(key,group);
  }
  return [...groups.values()].map(g=>({...g,fx:g.foreign&&g.covered===g.foreign?g.fx:null}));
}

// Supplemental broker-statement figures apply only to exact missing foreign
// sales. Never infer currency attribution from net sales, rates or FX fees.
export function saleReference(row){
  return [row.broker,row.id,new Date(row.at).toISOString(),row.ticker,row.priceCurrency,row.currency,String(row.realized)].join(',');
}
export function matchSaleFx(groups,text){
  if(!text.trim()||text.length>250000)throw Error('Paste up to 250 KB of closed FX rows.');
  const pending=groups.flatMap(g=>g.pending||[]);
  const keys=new Set(pending.map(saleReference)),seen=new Set(),result=new Map();
  for(const [index,line] of text.trim().split(/\r?\n/).entries()){
    const values=line.split(',').map(v=>v.trim());
    const raw=values.pop(),key=values.join(','),id=JSON.stringify(values.slice(0,2));
    if(values.length!==7||!keys.has(key)||seen.has(id)||!/^-?\d{1,12}(?:\.\d{1,8})?$/.test(raw))
      throw Error('Check sale identity, duplicate or signed FX amount at row '+(index+1)+'.');
    seen.add(id);result.set(key,Number(raw));
  }
  return result;
}
export function closedImpact(row,provided){
  const values=(row.pending||[]).filter(r=>provided.has(saleReference(r)));
  const covered=row.fxSales+values.length;
  const complete=!row.unknownPairs&&row.foreignSales>0&&covered===row.foreignSales;
  return {covered,fromStatement:values.length,
    value:complete?values.reduce((sum,r)=>sum+provided.get(saleReference(r)),row.closedFx):null};
}

// Parallel moves are an explicit scenario assumption. Only use instrument
// holdings, with no inferred option exposure, correlations or portfolio VaR.
export function volatilityRange(snapshot,inputs,vol,days){
  if(!Number.isFinite(vol)||vol<0||vol>500||!Number.isInteger(days)||days<1||days>252)return null;
  const width=vol*Math.sqrt(days/252);
  const low=accountShock(snapshot,{...inputs,market:inputs.market-width});
  const high=accountShock(snapshot,{...inputs,market:inputs.market+width});
  return low&&high?{width,low:low.value,high:high.value}:null;
}

export function alignedHistory(accounts,histories){
  if(accounts.length<2||accounts.some(a=>a.environment==='demo'||!a.snapshot))return [];
  const maps=accounts.map(a=>{
    const history=histories.find(h=>h?.accountId===a.id&&h.currency===a.snapshot.currency);
    const days=new Map();
    for(const point of history?.accountReturn?.valuePoints||[]){
      if(!Number.isFinite(point.at)||!Number.isFinite(point.value)||point.at<=0||point.at>Date.now()+1000)continue;
      const day=new Date(point.at).toISOString().slice(0,10);
      if(!days.has(day)||days.get(day).at<point.at)days.set(day,{...point,id:a.id,currency:history.currency});
    }
    return days;
  });
  return [...maps[0].keys()].filter(day=>maps.every(m=>m.has(day))).sort().reverse()
    .map(day=>({day,points:maps.map(m=>m.get(day))}));
}

const isin=/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
export function fundDisclosure(text,date,today){
  if(!validDay(date)||date>today||typeof text!=='string'||!text.trim()||text.length>200000)
    throw Error('Choose an observation date and paste up to 200 KB of holdings.');
  const seen=new Set(),totals=new Map();
  const rows=text.trim().split(/\r?\n/).map((line,i)=>{
    const fields=line.toUpperCase().split(',').map(v=>v.trim());
    const [fund,security,percent]=fields;
    const weight=Number(percent);
    const key=fund+'-'+security;
    if(fields.length!==3||!isin.test(fund)||!isin.test(security)||fund===security||seen.has(key)||
      !/^\d+(?:\.\d+)?$/.test(percent)||!(weight>0&&weight<=100))throw Error('Check disclosure row '+(i+1)+'. Use distinct ISIN pairs and positive percentage weights.');
    seen.add(key);
    totals.set(fund,(totals.get(fund)||0)+weight);
    if(totals.get(fund)>100.000001)throw Error('Total weights exceed 100% for '+fund+'.');
    return {fund,security,weight};
  });
  return {date,rows};
}

export function portfolioOverlap(accounts,disclosure){
  const result=[],groups=new Map();
  for(const a of accounts){
    if(!a.snapshot||a.environment==='demo')continue;
    const key=JSON.stringify([a.personId,a.snapshot.currency]);
    if(!groups.has(key))groups.set(key,{person:a.personId,currency:a.snapshot.currency,held:new Map()});
    const {held}=groups.get(key);
    for(const h of a.snapshot.holdings){
      const id=h.isin?.toUpperCase();
      if(!id||!isin.test(id)||!(h.quantity>0))continue;
      const entry=held.get(id)||{name:h.name,value:0};
      entry.value=Number.isFinite(h.value)&&Number.isFinite(entry.value)?entry.value+h.value:null;
      held.set(id,entry);
    }
  }
  for(const {person,currency,held} of groups.values()){
    for(const {fund,security,weight} of disclosure.rows){
      const direct=held.get(security),source=held.get(fund);
      if(!direct||!source)continue;
      result.push({person,currency,fund,security,weight,name:direct.name,direct:direct.value,
        indirect:source.value===null?null:source.value*weight/100});
    }
  }
  return result;
}

export function dividendProjection(day,annual,quantity,frequency,from){
  if(!validDay(day)||day<from||!Number.isFinite(annual)||annual<=0||!Number.isFinite(quantity)||quantity<=0||
    ![1,2,4,12].includes(frequency))return [];
  const [year,month,date]=day.split('-').map(Number);
  return Array.from({length:frequency},(_,i)=>{
    const target=month-1+i*12/frequency;
    const end=new Date(Date.UTC(year,target+1,0)).getUTCDate();
    return {date:new Date(Date.UTC(year,target,Math.min(date,end))).toISOString().slice(0,10),value:annual*quantity/frequency};
  });
}
