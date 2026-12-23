import {entryState,listingQuote,quoteKey} from './quotes.mjs';
import {starterSector} from './watchlist-sectors.mjs';
export const defaultFilter={text:'',group:'',sector:'',setup:'',move:'',price:'',volume:'',distance:''};
export function boardRow(entry,sheet,quotes,scan){
  const result=listingQuote(entry,quotes),quote=result?.quote;
  const q=result?.status==='ok'?quote:null;
  const zone=entryState(entry,sheet,result).location?.zone;
  const distance=zone&&q?.price>0?100*Math.max(0,zone.low-q.price,q.price-zone.high)/q.price:null;
  return {id:entry.id,group:entry.group,sector:starterSector(entry)||'Unclassified',setup:scan.byKey[quoteKey(entry)]?.stage||'unknown',
    price:q?.price,move:q?.changePercent,volume:q?.volume,distance,entry,quote,result};
}
export function matchesBoard(row,filter){
  return (!filter.text||(row.id+' '+(row.quote?.name||'')).toLowerCase().includes(filter.text.trim().toLowerCase()))&&
    ['group','sector','setup'].every(key=>!filter[key]||row[key]===filter[key])&&
    ['price','volume','move','distance'].every(key=>!filter[key]||Number.isFinite(row[key])&&
      (key==='distance'?row[key]<=Number(filter[key]):row[key]>=Number(filter[key])));
}
export function sortBoard(rows,order){
  if(!order)return rows;
  return rows.slice().sort((a,b)=>{
    if(['id','setup','sector','group'].includes(order))return a[order].localeCompare(b[order]);
    const x=a[order],y=b[order];
    if(!Number.isFinite(x))return Number.isFinite(y)?1:0;
    if(!Number.isFinite(y))return -1;
    return order==='distance'?x-y:y-x;
  });
}
export function parseBoardImport(value,entries){
  const ids=[...new Set(value.trim().toUpperCase().split(/[\s,]+/))];
  const unknown=ids.filter(id=>!entries.some(e=>e.id===id));
  if(unknown.length)throw Error('Add these exact listings under Manage symbols first · '+unknown.join(', '));
  return ids;
}

export function heatGroups(rows,field){
  const groups=new Map();
  for(const row of rows){
    const name=row[field]||'Unclassified';
    if(!groups.has(name))groups.set(name,{name,total:0,covered:0,up:0,down:0,sum:0});
    const group=groups.get(name);
    group.total++;
    if(!Number.isFinite(row.move)||row.result?.status!=='ok'||!row.quote?.sessionDate)continue;
    group.covered++;
    group.sum+=row.move;
    if(row.move>0)group.up++;
    if(row.move<0)group.down++;
  }
  return [...groups.values()].map(g=>({...g,mean:g.covered?g.sum/g.covered:null}))
    .sort((a,b)=>(b.mean??-Infinity)-(a.mean??-Infinity)||a.name.localeCompare(b.name));
}
export function membershipChanges(before,after){
  if(!before||!after)return null;
  return {added:after.filter(id=>!before.includes(id)),removed:before.filter(id=>!after.includes(id))};
}
