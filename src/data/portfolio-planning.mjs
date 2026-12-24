import {externalFunding,valuationWindow} from './portfolio-rate.mjs';

// Cash-flow adjusted estimates use linked Modified Dietz intervals. Historical
// valuations are required; deposits must never masquerade as investment gains.
const day=86400000,finite=Number.isFinite;
export function allocationPlan(snapshot,targets={}){
  const source=snapshot?(snapshot.source==='api'?'Trading 212':'Manual snapshot'):'—';
  const metadata={source,availableCash:finite(snapshot?.availableCash)?snapshot.availableCash:null};
  const empty={...metadata,rows:[],reason:'A complete positive account value, cash balance and holding values are required.'};
  if(!snapshot||!(snapshot.accountValue>0)||!finite(snapshot.cash)||snapshot.cash<0||snapshot.holdings.some(h=>!finite(h.value)||h.value<0))return empty;
  const sum=snapshot.cash+snapshot.holdings.reduce((n,h)=>n+h.value,0);
  if(Math.abs(sum-snapshot.accountValue)>Math.max(1,snapshot.accountValue*.005))return {...empty,reason:'Holdings and cash do not reconcile with account value. Refresh the broker snapshot before planning.'};
  const entries=[...snapshot.holdings.map(h=>({key:h.ticker,name:h.name,value:h.value,price:h.price,quantity:h.quantity,currency:h.instrumentCurrency})),{key:'CASH',name:'Cash',value:snapshot.cash}];
  if(Object.keys(targets).some(key=>!entries.some(e=>e.key===key)))return {...empty,reason:'A saved target is no longer held. Update the targets before preparing a plan.'};
  const configured=Object.keys(targets).length>0;
  return {...metadata,reason:null,configured,total:snapshot.accountValue,currency:snapshot.currency,rows:entries.map(e=>{
    const target=configured?(Object.hasOwn(targets,e.key)?targets[e.key]:0):null;
    const targetValue=target===null?null:snapshot.accountValue*target/100;
    const delta=targetValue===null?null:targetValue-e.value;
    let changeShares=null,targetShares=null;
    if(e.key!=='CASH'&&delta!==null&&e.price>0&&e.currency===snapshot.currency){
      const estimate=Math.floor(Math.abs(delta)/e.price*1e8)/1e8;
      changeShares=Math.sign(delta)*estimate;
      if(finite(e.quantity)){
        if(target===0)changeShares=-e.quantity;
        else changeShares=Math.max(-e.quantity,changeShares);
        targetShares=e.quantity+changeShares;
      }
    }
    return {...e,weight:e.value/snapshot.accountValue*100,target,targetValue,delta,changeShares,targetShares,
      shares:changeShares===null?null:Math.abs(changeShares)};
  })};
}
export function contributionBreakdown(snapshot,executions){
  const rows=new Map();
  function get(record,currency,instrumentCurrency){
    const {ticker,name,isin}=record,key=JSON.stringify([ticker,currency]);
    if(!rows.has(key))rows.set(key,{ticker,name,currency,open:0,realized:0,missing:0,
      sales:0,foreignSales:0,fxSales:0,closedFx:0,unknownPairs:0,pending:[]});
    const row=rows.get(key);
    if(isin&&row.isin&&isin!==row.isin||instrumentCurrency&&row.instrumentCurrency&&instrumentCurrency!==row.instrumentCurrency)
      row.ambiguous=true;
    row.isin ||= isin;
    row.instrumentCurrency ||= instrumentCurrency;
    return row;
  }
  for(const h of snapshot?.holdings||[]){
    const row=get(h,snapshot.currency,h.instrumentCurrency);
    row.open=finite(row.open)&&finite(h.unrealized)?row.open+h.unrealized:null;
  }
  for(const f of executions.items){
    if(f.side!=='SELL'&&!finite(f.realized))continue;
    const row=get(f,f.currency||'Unknown',f.priceCurrency);
    if(finite(f.realized))row.realized+=f.realized;else row.missing++;
    if(f.side!=='SELL')continue;
    row.sales++;
    if(!f.currency||!f.priceCurrency){row.unknownPairs++;continue;}
    if(f.priceCurrency===f.currency)continue;
    row.foreignSales++;
    if(finite(f.fxImpact)){row.fxSales++;row.closedFx+=f.fxImpact;}
    else if(f.brokerId&&Number.isSafeInteger(f.id)&&finite(f.at)&&finite(f.realized)){
      row.pending.push({broker:String(f.brokerId),id:String(f.id),at:f.at,ticker:f.ticker,priceCurrency:f.priceCurrency,
        currency:f.currency,realized:f.realized});
    }
  }
  const data=[...rows.values()].map(r=>({...r,total:r.open===null||r.missing||r.ambiguous||r.currency==='Unknown'?null:r.open+r.realized}));
  return {complete:executions.complete,coveredThrough:executions.coveredThrough,rows:data.sort((a,b)=>(b.total??-Infinity)-(a.total??-Infinity))};
}
export function performanceIndex(ledger,currency,from=0,now=Date.now()){
  const empty=reason=>({points:[],reason});
  if(!ledger.complete)return empty('Complete funding history is required.');
  const end=Math.min(now,ledger.coveredThrough||0);
  const values=valuationWindow(ledger.values.filter(v=>v.currency===currency),from,end);
  if(values.reason)return empty(values.reason);
  let {rows}=values;
  const funded=rows.findIndex(v=>v.value>0);rows=funded<0?[]:rows.slice(funded);
  if(rows.length<2)return empty('At least two positive dated account observations are required in this range.');
  const {flows,reason}=externalFunding(ledger.flows,currency,rows[0].at,rows.at(-1).at);
  if(reason)return empty(reason);
  let index=100,cursor=0,estimated=rows.some(v=>v.estimated),flowAdjusted=false;
  const points=[{at:rows[0].at,value:index,accountValue:rows[0].value}];
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i];let net=0,weighted=0;
    while(cursor<flows.length&&flows[cursor].at<=b.at){const {at,amount}=flows[cursor++];net+=amount;weighted+=amount*(b.at-at)/(b.at-a.at);flowAdjusted=true;}
    const capital=a.value+weighted;if(!(capital>0))return empty('A zero or negative capital interval prevents a reliable return index.');
    const factor=1+(b.value-a.value-net)/capital;
    if(!finite(factor)||factor<=0)return empty('A depleted account interval prevents a continuous return index.');
    index*=factor;if(!finite(index))return empty('The return index is outside the supported range.');points.push({at:b.at,value:index,accountValue:b.value});
  }
  return {points,reason:null,estimated,flowAdjusted,ratePercent:index-100,start:rows[0].at,end:rows.at(-1).at};
}
export function drawdownSummary(points){
  if(points.length<2)return null;
  let peak=points[0],max=0,worst=null,episode=null;
  for(const p of points){
    if(p.value>=peak.value-1e-10){if(episode&&worst?.peakAt===episode.peakAt&&!worst.recoveredAt)worst.recoveredAt=p.at;peak=p;episode=null;}
    else {const decline=(p.value/peak.value-1)*100;if(!episode)episode={peakAt:peak.at};if(decline<max){max=decline;worst={peakAt:peak.at,troughAt:p.at,recoveredAt:null};}}
  }
  const last=points.at(-1);return {currentPercent:(last.value/peak.value-1)*100,maxPercent:max,...worst,recoveryDays:worst?.recoveredAt?(worst.recoveredAt-worst.peakAt)/day:null,underwaterDays:episode?(last.at-episode.peakAt)/day:0};
}
export function benchmarkComparison(ledger,currency,prices,from=0,now=Date.now()){
  if(currency!=='USD')return {reason:'SPY and QQQ are USD benchmarks. Comparison requires a USD account; no FX conversion is assumed.',points:[]};
  if(prices?.currency!=='USD'||!prices.points?.length)return {reason:'Verified benchmark history is unavailable.',points:[]};
  // Pair each valuation with the latest known close. Iterating closes first
  // could reserve the same account observation for yesterday's price.
  const end=Math.min(now,ledger.coveredThrough||0);
  const {rows,reason}=valuationWindow(ledger.values.filter(v=>v.currency===currency),from,end);
  if(reason)return {points:[],reason};
  const matched=[];
  const closes=prices.points.filter(p=>finite(p.at)&&p.at>=from-day&&p.at<=end).sort((a,b)=>a.at-b.at);
  if(closes.some((p,i)=>i&&p.at===closes[i-1].at&&p.value!==closes[i-1].value))
    return {points:[],reason:'Conflicting benchmark closes at the same timestamp.'};
  let cursor=0;
  for(const v of rows){
    while(cursor<closes.length&&closes[cursor].at<=v.at)cursor++;
    if(!cursor)continue;
    const price=closes[cursor-1];
    if(v.at-price.at>day||!finite(price.value)||price.value<=0||matched.at(-1)?.benchmarkAt===price.at)continue;
    matched.push({...v,benchmarkAt:price.at,benchmarkPrice:price.value});
  }
  const index=performanceIndex({...ledger,values:matched},currency,from,now);
  if(index.reason)return {reason:'Not enough overlapping account observations and benchmark closes. '+index.reason,points:[]};
  const byTime=new Map(matched.map(p=>[p.at,p])),first=byTime.get(index.start),points=index.points.map(p=>({...p,benchmark:(byTime.get(p.at).benchmarkPrice/first.benchmarkPrice)*100,benchmarkAt:byTime.get(p.at).benchmarkAt}));
  return {...index,points,benchmarkPercent:points.at(-1).benchmark-100,benchmarkStart:first.benchmarkAt,benchmarkEnd:points.at(-1).benchmarkAt};
}
export {annualTotals} from './annual-report.mjs';
