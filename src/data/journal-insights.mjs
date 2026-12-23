import {journalAccountKey,journalDay,tradeResult,roundMoney,localStamp} from './journal.mjs';
import {reviewKey} from './review-stats.mjs';

export const inMonth=(t,month)=>journalDay(t.exitAt||t.entryAt).startsWith(month);
export const closedInMonth=(closes,month)=>{
  const groups=new Map();
  for(const row of closes){
    if(!journalDay(row.at).startsWith(month))continue;
    if(!groups.has(row.currency))groups.set(row.currency,[]);
    groups.get(row.currency).push(row);
  }
  return [...groups].map(([currency,rows])=>({currency,rows,reported:rows.reduce((sum,row)=>sum+row.result,0)/100}));
};

// A common order ID is insufficient for partials. Join only the same
// opening execution on the same account, direction and exact contract.
export function openingLots(trades){
  const groups=new Map();
  for(const t of trades){
    const key=JSON.stringify([journalAccountKey(t),t.symbol,t.strike,t.expiration,t.optionType,t.position,t.multiplier,
      t.entryExecutionId||null,t.entryExecutionId?null:t.id,t.entryAt,t.entryPrice]);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(t);
  }
  return [...groups.values()].map(rows=>{
    const total=rows.reduce((sum,t)=>sum+t.quantity,0);
    const exited=rows.filter(t=>t.exitAt).sort((a,b)=>Date.parse(a.exitAt)-Date.parse(b.exitAt));
    const remaining=total-exited.reduce((sum,t)=>sum+t.quantity,0);
    const gross=roundMoney(exited.reduce((s,t)=>s+tradeResult(t).gross,0));
    const fees=exited.some(t=>t.fees==null)?null:roundMoney(exited.reduce((s,t)=>s+t.fees,0));
    return {rows,total,exited,remaining,gross,fees,net:fees==null?null:roundMoney(gross-fees)};
  }).sort((a,b)=>Date.parse(b.rows[0].entryAt)-Date.parse(a.rows[0].entryAt));
}

export function reconciliation(trades){
  const events=[],keys=new Map();
  for(const t of trades){
    const {gross,net}=tradeResult(t);
    const issues=[];
    if(t.fees==null)issues.push('Missing fees');
    if(!t.exitAt)issues.push('Open or missing exit');
    if(t.exitAt&&t.reportedPnl!=null&&[gross,net].every(n=>n==null||Math.abs(roundMoney(n-t.reportedPnl))>=.01))
      issues.push('Reported P/L differs from available calculated amounts');
    if(!t.entryExecutionId&&t.source==='import')issues.push('No opening execution ID');
    const key=JSON.stringify([journalAccountKey(t),t.symbol,t.expiration,t.optionType,t.strike,t.position,
      t.quantity,t.multiplier,t.entryAt,t.entryPrice,t.exitAt,t.exitPrice]);
    const earlier=keys.get(key);
    if(earlier&&(!t.entryExecutionId||!earlier.entryExecutionId||t.entryExecutionId===earlier.entryExecutionId&&
      (!t.exitExecutionId||!earlier.exitExecutionId||t.exitExecutionId===earlier.exitExecutionId)))
      issues.push('Possible duplicate with matching prices and times');
    keys.set(key,t);
    if(issues.length)events.push({trade:t,issues});
  }
  return events;
}

export function reviewProgress(trades,entries,basis){
  const records=new Map(entries.map(row=>[row.key,row.value]));
  const emotions=new Map(),days=new Map();
  let completed=0,graded=0,met=0;
  for(const t of trades.filter(row=>row.exitAt)){
    const record=records.get(reviewKey(t));
    const done=!!record&&Object.values(record).some(v=>typeof v==='string'&&v.trim()&&v!=='[]');
    const day=journalDay(t.exitAt),grade=record?.grade?.trim();
    const score=grade&&Number.isFinite(+grade)&&+grade>=0&&+grade<=100?+grade:null;
    days.set(day,done&&(days.get(day)??true));
    if(done)completed++;
    if(score!==null){graded++;if(score>=80)met++;}
    const name=record?.emotion?.trim().toLowerCase();
    if(!name)continue;
    if(!emotions.has(name))emotions.set(name,{name,count:0,minutes:0,pnl:0,graded:0,score:0});
    const row=emotions.get(name),outcome=tradeResult(t);
    row.count++;row.minutes+=outcome.seconds/60;row.pnl+=outcome[basis];
    if(score!==null){row.graded++;row.score+=score;}
  }
  let streak=0,record=0;
  for(const day of [...days.keys()].sort()){
    streak=days.get(day)?streak+1:0;
    record=Math.max(streak,record);
  }
  return {completed,graded,met,streak,record,emotions:[...emotions.values()]};
}

export function questions(value){
  try{
    const list=JSON.parse(value||'[]');
    return Array.isArray(list)?list.filter(row=>typeof row?.label==='string'&&row.label.trim()&&typeof row.answer==='string')
      .slice(0,6).map(row=>({label:row.label.slice(0,80),answer:row.answer.slice(0,300)})):[];
  }catch{return [];}
}

export function statementRows(trades,entries,{include=true,details=false,process=false,clock='UTC',ticker='',status='all'}={}){
  const values=new Map(entries.map(row=>[row.key,row.value]));
  const time=at=>!at?'':clock==='Skopje'?localStamp(at):at;
  const columns=[...(include?['Firm','Account']:[]),'Ticker','Expiration','Side','Strike','Position','Quantity','Multiplier','Entry '+clock,'Entry price','Exit '+clock,'Exit price','Fees USD','Gross USD','Net USD',
    ...(details?['Entry order','Entry execution','Exit order','Exit execution','Reported USD','Source']:[]),
    ...(process?['Emotion','Setup','Adherence','Tags','Question','Answer','Additional fields','Notes']:[])];
  const selected=trades.filter(t=>(!ticker||t.symbol===ticker)&&(status==='all'||!!t.exitAt===(status==='closed')));
  return [columns,...selected.map(t=>{
    const {gross,net}=tradeResult(t);
    const record=values.get(reviewKey(t))||{};
    return [...(include?[t.firm,t.account]:[]),t.symbol,t.expiration,t.optionType,t.strike,t.position,t.quantity,t.multiplier,
      time(t.entryAt),t.entryPrice,time(t.exitAt),t.exitPrice,t.fees,gross,net,
      ...(details?[t.entryOrderId,t.entryExecutionId,t.exitOrderId,t.exitExecutionId,t.reportedPnl,t.source]:[]),
      ...(process?[record.emotion,record.setup,record.grade,[...t.tags,record.tags].filter(Boolean).join(', '),record.question,record.answer,
        questions(record.extra).map(q=>q.label+' = '+q.answer).join(' · '),t.notes]:[])];
  })];
}

// Missing account IDs must never merge different accounts just because the
// currency matches. Owner labels and statement identifiers stay separate.
export function cfdAccounts(closes,month,entries){
  const labels=new Map(),groups=new Map();
  for(const {key,value} of entries){
    if(!key.startsWith('cfd-group-')||!value.references)continue;
    for(const ref of value.references.split(','))if(!labels.has(ref))labels.set(ref,value.label||'');
  }
  for(const row of closes){
    if(!journalDay(row.at).startsWith(month))continue;
    const account=row.account||labels.get(row.reference)||'';
    const origin=row.account?'Statement':account?'Owner label':'Unassigned';
    const key=JSON.stringify([origin,account,row.currency]);
    if(!groups.has(key))groups.set(key,{key,account,origin,currency:row.currency,rows:[]});
    groups.get(key).rows.push(row);
  }
  return [...groups.values()].map(group=>({...group,
    reported:group.account||group.rows.length===1?group.rows.reduce((s,r)=>s+r.result,0)/100:null}));
}

// Group overlapping lots only within the exact contract, direction, firm and
// account. A fresh position at the flattening timestamp stays separate.
export function positionRuns(trades){
  const active=new Map(),runs=[];
  for(const lot of openingLots(trades).reverse()){
    const [t]=lot.rows;
    const key=JSON.stringify([journalAccountKey(t),t.symbol,t.strike,t.expiration,t.optionType,t.position,t.multiplier]);
    let run=active.get(key);
    const start=Date.parse(t.entryAt);
    if(!run||start>=run.end){
      run={lots:[],rows:[],total:0,end:start};
      runs.push(run);active.set(key,run);
    }
    run.lots.push(lot);
    run.rows.push(...lot.rows);
    run.total+=lot.total;
    run.end=lot.remaining?Infinity:Math.max(run.end,Date.parse(lot.exited.at(-1).exitAt));
  }
  return runs.reverse().map(run=>{
    const events=run.lots.flatMap(lot=>[
      {entry:true,at:Date.parse(lot.rows[0].entryAt),quantity:lot.total,price:lot.rows[0].entryPrice},
      ...lot.exited.map(row=>({entry:false,at:Date.parse(row.exitAt),quantity:row.quantity,price:row.exitPrice}))
    ]).sort((a,b)=>a.at-b.at||Number(b.entry)-Number(a.entry));
    let remaining=0;
    for(const event of events){
      remaining+=event.entry?event.quantity:-event.quantity;
      event.remaining=remaining;
    }
    const exited=run.rows.filter(t=>t.exitAt).sort((a,b)=>Date.parse(a.exitAt)-Date.parse(b.exitAt));
    const gross=roundMoney(exited.reduce((s,t)=>s+tradeResult(t).gross,0));
    const fees=exited.some(t=>t.fees==null)?null:roundMoney(exited.reduce((s,t)=>s+t.fees,0));
    return {...run,events,exited,remaining,gross,fees,net:fees==null?null:roundMoney(gross-fees)};
  });
}
