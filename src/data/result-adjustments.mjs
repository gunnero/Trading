import {journalDay} from './journal.mjs';
import {validDay,convertMoney,addMoney,subtractMoney,decimal,magnitude} from './transfers.mjs';

export function fromMinor(amount){
  if(!Number.isSafeInteger(amount))return null;
  const n=BigInt(amount),abs=n<0n?-n:n;
  return decimal((n<0n?'-':'')+(abs/100n)+'.'+String(abs%100n).padStart(2,'0'));
}

// Optionally supplement a missing close-date fixing, explicitly identified as
// supplied by the owner. Never replace an existing fixing or carry rates over.
function suppliedPairs(text){
  const rates=new Map();
  if(!text.trim())return rates;
  for(const [i,line] of text.trim().split(/\r?\n/).entries()){
    const [day,currency,from,to,...extra]=line.split(',').map(s=>s.trim());
    const key=day+'-'+currency;
    if(!validDay(day)||!/^[A-Z]{3}$/.test(currency)||currency==='USD'||rates.has(key)||extra.length||
      ![from,to].every(n=>/^\d{1,9}(?:\.\d{1,8})?$/.test(n)&&Number(n)>0)||currency==='MKD'&&Number(from)!==1)
      throw Error('Check fixing date, currency and positive rates in row '+(i+1)+'.');
    rates.set(key,{from,to});
  }
  return rates;
}
export function translatedCloses(rows,fx,text=''){
  let total='0';
  const overrides=suppliedPairs(text);
  const entries=rows.map(row=>{
    const date=journalDay(row.at),rates=fx?.byDate?.[date],currency=row.currency;
    const value=fromMinor(row.result);
    let from=currency==='MKD'?'1':rates?.[currency],to=rates?.USD,origin='Dated NBRM rate';
    if(currency==='USD'){from=to='1';origin='USD';}
    else if(!from||!to){
      const added=overrides.get(date+'-'+currency);
      if(added){from=added.from;to=added.to;origin='Owner-supplied rate';}
    }
    let usd=null;
    try{if(value!==null&&from&&to)usd=convertMoney(value,from,to);}catch{/* Missing fixing */}
    total=usd===null||total===null?null:addMoney(total,usd);
    return {date,value,currency,from,to,origin:usd===null?'Unavailable':origin,usd,symbol:row.symbol};
  });
  return {entries,total,missing:entries.filter(r=>r.usd===null).length};
}

const keyOf=row=>'bank-charge-'+row.id;
const reference=row=>JSON.stringify([row.sourceKey,row.date,row.booked,row.amount,row.currency,
  row.settlementAmount,row.review?.platform,row.review?.activity,row.description]);

// Never deduct the full installment purchase on each statement line. A card
// installment needs its own settled MKD amount and matching booking-day rate.
export function bankCandidates(bank,fx){
  const candidates=bank.filter(r=>r.id&&!r.settlementOnly&&['cost','refund'].includes(r.review?.activity));
  const counts=new Map();
  for(const row of candidates){
    const key=reference(row);
    counts.set(key,(counts.get(key)||0)+1);
  }
  return candidates.map(row=>{
    const refund=row.review.activity==='refund';
    const installment=row.kind==='card'&&/\s\d{1,2}\/\d{1,2}$/.test(row.description?.trim()||'');
    const original=installment?row.settlementAmount:row.amount;
    const unit=installment?'MKD':row.currency;
    const from=installment?'1':row.from,to=installment?fx?.byDate?.[row.booked]?.USD:row.to;
    let issue='',usd=null;
    if(!validDay(row.booked)||installment&&!validDay(row.bookingDate))issue='No booking date';
    else if(row.possibleChange||row.possibleDuplicate||counts.get(reference(row))>1||row.checks?.includes('Possible repeat'))issue='Resolve possible duplicate or correction';
    else if(!original||!unit||!Number(original)||original.startsWith('-')===refund)issue=installment?'Check installment settlement':'Check payment direction';
    // convertMoney defaults to an MKD target. A missing USD fixing can
    // never use that default, even when the original charge was in MKD.
    else if(!from||!to)issue='No valid dated conversion';
    else{
      try{usd=convertMoney(original,from,to);}catch{issue='No valid dated conversion';}
    }
    return {label:row.description||row.review.platform,key:keyOf(row),date:row.booked,original,unit,from,to,
      usd,issue,refund,match:reference(row),platform:row.review.platform};
  });
}

export function bankSelections(candidates,entries,manual,start,end){
  const byKey=new Map(candidates.map(c=>[c.key,c]));
  const included=[],blocked=[];
  for(const entry of entries){
    if(!entry.key.startsWith('bank-charge-'))continue;
    const {value,key}=entry;
    const c=byKey.get(key);
    if((value.booked<start||value.booked>end)&&(!c||c.date<start||c.date>end))continue;
    let issue=c?.issue;
    if(!c||value.match!==c.match||value.usd!==c.usd||value.from!==c.from||value.to!==c.to)
      issue='The bank record or dated conversion changed';
    else if(manual.some(m=>!c.refund&&m.date===c.date&&decimal(m.amount)===magnitude(c.usd)))
      issue='Possible match with a manual cost';
    if(issue)blocked.push({key,label:c?.label||value.label,issue});
    else included.push(c);
  }
  return {included,blocked,total:included.reduce((s,r)=>subtractMoney(s,r.usd),'0')};
}
