import {fromMinor} from './result-adjustments.mjs';
import {groupInstallments,validDay,normalizeExport,decimal,addMoney,subtractMoney} from './transfers.mjs';

// Match occurrences, so a second identical charge cannot reuse the first match.
export function statementDiff(input,source,ledger,from,to){
  if(!validDay(from)||!validDay(to)||to<from)throw Error('Choose a valid review period.');
  const key=r=>JSON.stringify([r.date,r.bookingDate??null,r.currency,r.amount==null?null:decimal(r.amount),
    r.description,r.recipient??null,r.fee??null,r.balance??null,r.settlementAmount??null,r.status??null]);
  const keep=r=>{const day=r.bookingDate||r.date;return !validDay(day)||day>=from&&day<=to;};
  const statement=normalizeExport(input,source).filter(keep);
  if(!statement.length)throw Error('No statement entries for these dates.');
  const pending=new Map(),counts=new Map(),issues=[];
  for(const row of ledger.filter(r=>r.sourceKey===source.key&&keep(r))){
    const id=key(row);
    if(!pending.has(id))pending.set(id,[]);
    pending.get(id).push(row);
  }
  let matches=0;
  for(const row of statement){
    const id=key(row);
    if(counts.has(id))issues.push({reason:'Repeated in statement',row});
    counts.set(id,true);
    if(!validDay(row.date)||!row.currency||row.amount==null)issues.push({reason:'Incomplete statement row',row});
    if(pending.get(id)?.pop())matches++;
    else issues.push({reason:'Only in statement',row});
  }
  for(const rows of pending.values())for(const row of rows)issues.push({reason:'Only in ledger',row});
  return {matches,issues};
}

export function paymentDates(start,count){
  if(!validDay(start)||!Number.isInteger(count)||count<1||count>120)return [];
  const d=new Date(start);
  return Array.from({length:count},(_,index)=>{
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+index+1,0));
    last.setUTCDate(Math.min(last.getUTCDate(),d.getUTCDate()));
    return last.toISOString().slice(0,10);
  });
}

export function installmentDates(rows){
  return groupInstallments(rows).flatMap(group=>{
    if(!group.children||group.children.some(r=>r.review?.activity==='exclude'))return [];
    const last=group.children.at(-1),paid=Number(last.description.trim().match(/(\d+)\/\d+$/)?.[1]);
    if(!validDay(last.bookingDate)||!paid||paid>=group.installmentCount)return [];
    // The card's original amount can be the whole purchase. Project only a known settlement.
    return paymentDates(last.bookingDate,group.installmentCount-paid+1).slice(1).map((date,i)=>({
      label:group.description+' '+(paid+i+1)+'/'+group.installmentCount,date,
      amount:last.settlementAmount??null,currency:'MKD',id:group.id
    }));
  });
}

export function adjustedNet(base,costs,accounts){
  const seen=new Set(),included=[],conflicts=[];
  let total='0';
  for(const c of costs){
    if(c.include!=='yes'||c.kind==='Commission'||c.inResults==='yes'||(c.account&&!accounts.includes(c.account)))continue;
    const id=JSON.stringify([c.account||'',c.date,c.label.trim().toLowerCase(),decimal(c.amount)]);
    if(seen.has(id)){conflicts.push(c);continue;}
    seen.add(id);included.push(c);total=addMoney(total,c.amount);
  }
  return {included,total,conflicts,net:base==null||conflicts.length?null:subtractMoney(base,total)};
}

// Trading 212 returns signed integer minor units. Keep an independent ledger per
// account currency when the statement does not identify individual accounts.
export function cfdTotals(closes){
  const totals=new Map();
  for(const {currency,result} of closes){
    const bucket=totals.get(currency)||{currency,count:0,value:'0'};
    bucket.count++;
    bucket.value=bucket.value!==null&&Number.isSafeInteger(result)?
      addMoney(bucket.value,fromMinor(result)):null;
    totals.set(currency,bucket);
  }
  return [...totals.values()];
}
