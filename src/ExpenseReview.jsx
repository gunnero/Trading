import {useCallback,useEffect,useState} from 'react';
import {useRecords,Attachments} from './PrivateRecords';
import {apiFetch} from './auth-client';
import {ibkrRequest} from './IbkrConnection';
import {unifiedJournal} from './data/review-stats.mjs';
import {journalStats,journalDay} from './data/journal.mjs';
import {addMoney,subtractMoney,moneyText,validDay} from './data/transfers.mjs';
import {ledgerReview,monthlyCosts,forecast,validCost} from './data/expense-review.mjs';
import {csvText} from './data/statement.mjs';
import {saveReport} from './DeskLibrary';

const usd=v=>moneyText(v,'USD');
const sum=items=>items.reduce((acc,c)=>addMoney(acc,c.amount),'0');
export function ExpenseReview(props){
  const [expanded,show]=useState(false);
  return <details className="panel expense-review" onToggle={e=>show(e.currentTarget.open)}>
    <summary>Reconciliation, expenses and statements</summary>
    {expanded&&<Costs {...props}/>}
  </details>;
}

function Costs({token,rows,fx,trades=[]}){
  const today=journalDay(new Date().toISOString());
  const [start,from]=useState(today.slice(0,4)+'-01-01'),[end,to]=useState(today);
  const [document,select]=useState(''),[filter,issues]=useState(false);
  const [remote,load]=useState(null),[message,report]=useState('');
  const request=useCallback((path,options)=>apiFetch(path,{...options,headers:{...options.headers,'X-Transfers-Token':token}}),[token]);
  const records=useRecords('/api/transfers/costs',request);
  useEffect(()=>{
    let alive=true;
    ibkrRequest('/api/journal/ibkr').then(result=>{if(alive)load(result.journal.trades);}).catch(()=>{if(alive)load(false);});
    return ()=>{alive=false;};
  },[]);
  const inPeriod=day=>validDay(day)&&day>=start&&day<=end;
  const bank=ledgerReview(rows,fx).filter(r=>!validDay(r.booked)||inPeriod(r.booked));
  const flagged=bank.filter(row=>row.checks.length);
  const all=records.entries.map(r=>({...r.value,id:r.key})).filter(validCost);
  const costs=all.filter(c=>inPeriod(c.date));
  const selected=costs.filter(c=>c.include==='yes'&&c.kind!=='Commission');
  const journal=unifiedJournal(trades,remote||[]).flatMap(a=>a.trades.filter(t=>t.exitAt&&inPeriod(journalDay(t.exitAt))));
  const stats=journalStats(journal);
  const net=remote&&records.ready&&journal.length&&Number.isFinite(stats.net)?subtractMoney(stats.net.toFixed(2),sum(selected)):null;
  async function add(e){
    e.preventDefault();report('');
    const form=e.currentTarget;
    const c=Object.fromEntries(new FormData(form));
    c.label=c.label.trim();
    if(!validCost(c)||c.date>today)return report('Check the date, name and positive USD amount.');
    if(all.some(item=>item.label.toLowerCase()===c.label.toLowerCase()&&item.date===c.date&&Number(item.amount)===Number(c.amount)))
      return report('That expense is already recorded.');
    if(c.kind==='Commission')delete c.include;
    if(await records.change(crypto.randomUUID(),c)){
      form.reset();report(inPeriod(c.date)?'Expense recorded.':'Expense recorded outside this date range.');
    }
  }
  function download(){
    const data=[['Source','Booked','Original date','Description','Original','Currency','Rate to MKD','USD to MKD','USD equivalent','MKD settlement','Category','Checks','Include in expense adjustment']];
    for(const r of bank)data.push([r.sourceLabel,r.booked,r.date,r.description,r.amount,r.currency,r.currency==='USD'?'':r.from,r.currency==='USD'?'':r.to,r.usd,r.settlementAmount,r.settlementOnly?'Settlement only':r.review?.activity,r.checks.join(' / '),'']);
    for(const c of costs)data.push(['Manual expense',c.date,c.date,c.label,c.amount,'USD','','',c.amount,'',c.kind,c.repeat,selected.includes(c)?'Yes':'No']);
    saveReport(csvText(data),'review-'+start+'-'+end+'.csv','text/csv');
  }
  return <>
    <div className="record-line">
      <label>Review from <input type="date" value={start} onChange={e=>from(e.target.value)}/></label>
      <label>Review through <input type="date" value={end} onChange={e=>to(e.target.value)}/></label>
      <button className="text-button" disabled={!records.ready||!validDay(start)||!validDay(end)||end<start} onClick={download}>Accountant CSV</button>
    </div>
    <p>Individual bank records, including excluded entries and settlements. USD equivalents use booking-date rates. Review flags before totaling. Undated records stay visible.</p>
    <label><input type="checkbox" checked={filter} onChange={e=>issues(e.target.checked)}/> Only flagged · {flagged.length} of {bank.length}</label>
    <div className="expense-scroll">
      {(filter?flagged:bank).map(r=><div key={r.id}>
        <b>{r.booked||'Undated'} · {r.description}</b> · {r.amount} {r.currency} → {usd(r.usd)}
        {r.currency!=='USD'&&<small> · MKD per unit {r.from||'—'} / per USD {r.to||'—'}</small>}
        <span className="amber"> {r.checks.join(' · ')}</span>
        <button className="text-button" onClick={()=>select(document===r.id?'':r.id)}>Documents</button>
        {document===r.id&&<Attachments records={records} scope={'bank-'+r.id}/>}
      </div>)}
    </div>
    <h3>Additional USD costs</h3>
    <p>Closed option trades from the journal and IBKR Flex · {journal.length} exits by Skopje date. Deposits and withdrawals stay separate. Only include costs missing from recorded results. Commissions are reference only.</p>
    <strong>{remote===false?'IBKR records unavailable':net==null?'Adjusted result unavailable until trades, records and fees are complete':usd(stats.net.toFixed(2))+' − '+usd(sum(selected))+' = '+usd(net)}</strong>
    <form className="record-line" onSubmit={add}>
      <input type="date" name="date" aria-label="Cost date" max={today} defaultValue={today} required/>
      <input name="label" aria-label="Expense name" placeholder="Expense name" required maxLength={80}/>
      <input name="amount" aria-label="Expense amount USD" type="number" min=".01" step=".01" required placeholder="USD"/>
      <select aria-label="Expense category" name="kind">{['Market data','Platform','Subscription','Commission','Other'].map(c=><option key={c}>{c}</option>)}</select>
      <select aria-label="Recurrence" name="repeat"><option>One time</option><option>Monthly</option></select>
      <label><input type="checkbox" name="include" value="yes"/> Deduct once from net</label>
      <button className="button secondary" disabled={records.busy}>Record expense</button>
    </form>
    <p role="status">{records.error||message}</p>
    {monthlyCosts(costs).map(([month,c])=><p key={month}>{month} · Monthly {usd(c.recurring)} · One time {usd(c.oneTime)}</p>)}
    {costs.map(c=><div key={c.id} className="record-line">
      {c.date} · {c.label} · {usd(c.amount)} · {selected.includes(c)?'Deducted':'Reference'}
      <Attachments records={records} scope={c.id}/>
      <button className="text-button" disabled={records.busy||records.files.some(f=>f.key===c.id)} onClick={()=>{if(confirm('Remove this expense?'))records.change(c.id,null);}}>Remove expense</button>
    </div>)}
    <details><summary>Forecast · next three monthly payments per recurring expense</summary>
      <p>Projected from the latest payment by name. No transactions created.</p>
      {forecast([...new Map([...all].sort((a,b)=>a.date.localeCompare(b.date)).map(c=>[c.label.toLowerCase(),c])).values()],today).map(c=><p key={c.id+c.date}>{c.date} · {c.label} · {usd(c.amount)}</p>)}
    </details>
  </>;
}
