import {validDay,addMoney,decimal,convertMoney} from './transfers.mjs';

export function ledgerReview(rows,fx){
  const seen=new Set();
  return rows.map(row=>{
    const date=row.bookingDate||row.date;
    const key=JSON.stringify([row.sourceKey||row.sourceLabel,date,row.description,row.amount,row.currency]);
    const checks=[];
    if(!validDay(date)||row.amount==null||!row.currency)checks.push('Missing fields');
    if(seen.has(key))checks.push('Possible repeat');
    if(!row.review&&!row.settlementOnly)checks.push('Unassigned');
    seen.add(key);
    const rates=fx?.byDate?.[date];
    const from=row.currency==='MKD'?'1':rates?.[row.currency];
    const own=row.currency==='USD';
    let usd=null;
    try{
      if(row.amount!=null&&(own||from&&rates?.USD))usd=own?decimal(row.amount):convertMoney(row.amount,from,rates.USD);
    }catch{/* Missing or invalid dated rate. */}
    if(!usd)checks.push('No conversion');
    return {...row,booked:date,checks,usd,from:own?'1':from,to:own?'1':rates?.USD};
  });
}
export function validCost(c){
  return validDay(c?.date)&&typeof c.label==='string'&&c.label.trim().length>0&&/^\d{1,10}(\.\d{1,2})?$/.test(c.amount)&&Number(c.amount)>0;
}
export function monthlyCosts(rows){
  const months=new Map();
  for(const item of rows.filter(validCost)){
    const month=item.date.slice(0,7),totals=months.get(month)||{recurring:'0',oneTime:'0'};
    const key=item.repeat==='Monthly'?'recurring':'oneTime';
    totals[key]=addMoney(totals[key],item.amount);
    months.set(month,totals);
  }
  return [...months].sort(([a],[b])=>b.localeCompare(a));
}
export function forecast(rows,today){
  return rows.filter(c=>validCost(c)&&c.repeat==='Monthly'&&c.date<=today).flatMap(c=>{
    const date=new Date(today),start=new Date(c.date);
    const output=[];
    for(let i=0;i<=3;i++){
      const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+i+1,0));
      last.setUTCDate(Math.min(start.getUTCDate(),last.getUTCDate()));
      const day=last.toISOString().slice(0,10);
      if(day>today&&output.length<3)output.push({...c,date:day});
    }
    return output;
  }).sort((a,b)=>a.date.localeCompare(b.date));
}
