import {useState} from 'react';
import {moneyText,validDay,decimal} from './data/transfers.mjs';
import {statementDiff,paymentDates,installmentDates} from './data/cash-review.mjs';

export function StatementCheck({sources,ledger,start,end}){
  const [key,choose]=useState(''),[result,set]=useState(null);
  const source=sources.find(s=>s.key===key);
  async function check(e){
    const file=e.target.files[0];e.target.value='';
    if(!file)return;
    try{
      if(file.size>8*1024*1024)throw Error('Select a file up to 8 MB.');
      const data=JSON.parse(await file.text());
      set({...statementDiff(data,source,ledger,start,end),ledger,key,start,end});
    }catch(error){set({error:error instanceof SyntaxError?'Invalid JSON file.':error.message,ledger,key,start,end});}
  }
  const current=result&&result.key===key&&result.start===start&&result.end===end&&result.ledger===ledger?result:null;
  return <details>
    <summary>Compare with a statement</summary>
    <p>Choose the matching NLB account or card, then its JSON export for the review dates above. Comparison runs in this browser. It keeps repeated entries separate. Changed details appear on both sides. No entries are saved.</p>
    <div className="record-line">
      <select aria-label="Statement source" value={key} onChange={e=>{choose(e.target.value);set(null);}}>
        <option value="">Select source</option>{sources.map((s,i)=><option key={s.key} value={s.key}>{s.label||s.kind+' '+(i+1)} {s.currency}</option>)}
      </select>
      <input aria-label="Compare NLB JSON" disabled={!source} type="file" accept="application/json,.json" onChange={check}/>
      <button className="text-button" onClick={()=>set(null)}>Clear comparison</button>
    </div>
    <div role="status">{current&&(current.error||current.matches+' matched · '+current.issues.length+(current.issues.length===1?' check':' checks'))}</div>
    <div className="expense-scroll">{current?.issues?.map(({reason,row:r},i)=><p key={i}>
      <strong>{reason}</strong> · {r.bookingDate||r.date||'Undated'} · {r.description} · {moneyText(r.amount,r.currency)}
    </p>)}</div>
  </details>;
}

export function TransferForecast({records,rows,today,report}){
  const plans=records.entries.filter(r=>r.value?.type==='cashSchedule');
  const payments=plans.flatMap(({key,value:c})=>paymentDates(c.first,Number(c.count)).map((date,i)=>({
    id:key,date,label:c.label+' '+(i+1)+'/'+c.count,amount:c.amount,currency:c.currency
  })));
  const items=[...payments,...installmentDates(rows)].sort((a,b)=>a.date.localeCompare(b.date));
  async function add(e){
    e.preventDefault();
    const form=e.currentTarget,c=Object.fromEntries(new FormData(form));
    c.count=Number(c.count);c.label=c.label.trim();
    try{c.amount=decimal(c.amount);}catch{return report('Check the signed payment amount.');}
    if(c.amount==='0'||!validDay(c.first)||!paymentDates(c.first,c.count).length||!c.label)
      return report('Check the first date, name and number of monthly transfers.');
    if(plans.some(({value:v})=>v.first===c.first&&v.label===c.label&&v.amount===c.amount&&v.currency===c.currency))
      return report('That schedule already exists.');
    if(await records.change(crypto.randomUUID(),{...c,count:String(c.count),type:'cashSchedule'})){
      form.reset();report('Transfer schedule saved.');
    }
  }
  return <details>
    <summary>Transfer and installment forecast</summary>
    <p>Monthly estimates only. Use negative amounts for outgoing transfers. Card projections use the last booked settlement from recognized installment groups. Earlier dates remain unverified until you compare them with the ledger. Projections never change balances or expenses.</p>
    <form className="record-line" onSubmit={add}>
      <input name="label" aria-label="Transfer name" placeholder="Transfer name" maxLength={80} required/>
      <label>First date <input type="date" name="first" min="1900-01-01" max="9900-01-01" defaultValue={today} required/></label>
      <input type="number" name="amount" aria-label="Signed transfer amount" placeholder="Amount" min="-999999999" max="999999999" step=".01" required/>
      <select name="currency" aria-label="Schedule currency"><option>USD</option><option>EUR</option><option>MKD</option></select>
      <label>Months <input name="count" type="number" min="1" max="120" defaultValue="12" required/></label>
      <button disabled={!records.ready||records.busy} className="button secondary">Add schedule</button>
    </form>
    {plans.map(({key,value})=><div className="record-line" key={key}>{value.label} · {value.first} · {value.count} months
      <button className="text-button" disabled={records.busy} onClick={()=>{if(confirm('Remove this forecast schedule?'))records.change(key,null);}}>Remove schedule</button>
    </div>)}
    <div className="expense-scroll">{items.length?items.map(c=><p key={c.id+c.date}>
      {c.date} · {c.date<today?'Past estimate':'Expected'} · {c.label} · {moneyText(c.amount,c.currency)}
    </p>):<p>No schedules or pending card installments.</p>}</div>
  </details>;
}
