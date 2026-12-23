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

import {StatementCheck,TransferForecast} from './CashReview';
import {adjustedNet,cfdTotals} from './data/cash-review.mjs';

import {BankAdjustments,ForeignCloses} from './ResultAdjustments';
import {bankCandidates,bankSelections,translatedCloses} from './data/result-adjustments.mjs';

const usd=v=>moneyText(v,'USD');
const sum=items=>items.reduce((acc,c)=>addMoney(acc,c.amount),'0');
export function ExpenseReview(props){
  const [expanded,show]=useState(false);
  return <details className="panel expense-review" onToggle={e=>show(e.currentTarget.open)}>
    <summary>Reconciliation, expenses and statements</summary>
    {expanded&&<Costs {...props}/>}
  </details>;
}

function Costs({token,rows,ledger,sources,fx,trades=[]}){
  const today=journalDay(new Date().toISOString());
  const [start,from]=useState(today.slice(0,4)+'-01-01'),[end,to]=useState(today);
  const [document,select]=useState(''),[filter,issues]=useState(false);
  const [remote,load]=useState(null),[message,report]=useState('');
  const [translate,setTranslate]=useState(false),[fixings,edit]=useState('');
  const [incomplete,flag]=useState(false);
  const [cfd,loadCfd]=useState(null),[scope,focus]=useState('');
  const request=useCallback((path,options)=>apiFetch(path,{...options,headers:{...options.headers,'X-Transfers-Token':token}}),[token]);
  const records=useRecords('/api/transfers/costs',request);
  useEffect(()=>{
    let alive=true;
    ibkrRequest('/api/journal/ibkr').then(result=>{if(alive){flag(!!(result.unmatched?.length||result.lifecycleReview?.length));load(result.journal.trades);}}).catch(()=>{if(alive)load(false);});
    apiFetch('/api/journal/trading212-cfd?view=performance').then(async response=>{
      if(!response.ok)throw Error();
      const data=await response.json();
      if(alive)loadCfd(data.closes);
    }).catch(()=>{if(alive)loadCfd(false);});
    return ()=>{alive=false;};
  },[]);
  const inPeriod=day=>validDay(day)&&day>=start&&day<=end;
  const reviewed=ledgerReview(rows,fx);
  const bank=reviewed.filter(r=>!validDay(r.booked)||inPeriod(r.booked));
  const flagged=bank.filter(row=>row.checks.length);
  const all=records.entries.map(r=>({...r.value,id:r.key})).filter(validCost);
  const costs=all.filter(c=>inPeriod(c.date));
  const groups=unifiedJournal(trades,remote||[]);
  const accounts=groups.map(a=>[a.account,a.firm+' · '+a.label]);
  const closes=(cfd||[]).filter(c=>inPeriod(journalDay(c.at)));
  const other=closes.filter(c=>c.currency!=='USD');
  const usdCloses=closes.filter(c=>c.currency==='USD');
  const includeCfd=!scope||scope==='cfd';
  if((cfd||[]).length)accounts.push(['cfd','Trading 212 · CFD statements']);
  const converting=translate&&includeCfd&&other.length>0;
  let translation,translationError;
  try{translation=translatedCloses(other,fx,fixings);}catch(error){translationError=error.message;}
  const dollars=translatedCloses(usdCloses,fx);
  const cfdValue=converting?translation?.total==null||dollars.total===null?null:addMoney(dollars.total,translation.total):dollars.total;
  const journal=groups.filter(a=>!scope||scope===a.account).flatMap(a=>a.trades.filter(t=>t.exitAt&&inPeriod(journalDay(t.exitAt))));
  const stats=journalStats(journal);
  const cfdReady=!includeCfd||(Array.isArray(cfd)&&cfdValue!==null);
  const needsFlex=!scope||groups.some(a=>a.account===scope&&a.firm==='IBKR');
  const checkFills=incomplete&&needsFlex;
  const enough=journal.length||includeCfd&&(usdCloses.length||converting);
  const base=!checkFills&&(!needsFlex||remote)&&cfdReady&&records.ready&&enough&&
    (!journal.length||Number.isFinite(stats.net))&&(!scope||accounts.some(([k])=>k===scope))?
    addMoney(includeCfd?cfdValue:'0',journal.length?stats.net.toFixed(2):'0'):null;
  const manual=adjustedNet(base,scope?costs.filter(c=>c.account===scope):costs,accounts.map(([k])=>k));
  const {included:selected,conflicts}=manual;
  const candidates=bankCandidates(reviewed,fx);
  const bankReview=bankSelections(candidates,records.entries,selected,start,end);
  const blocked=!scope&&bankReview.blocked.length>0;
  const deduction=addMoney(sum(selected),scope?'0':bankReview.total);
  const net=blocked||manual.net===null?null:subtractMoney(base,deduction);
  async function add(e){
    e.preventDefault();report('');
    const form=e.currentTarget;
    const c=Object.fromEntries(new FormData(form));
    c.label=c.label.trim();
    if(!validCost(c)||c.date>today)return report('Check the date, name and positive USD amount.');
    if(all.some(item=>(item.account||'')===c.account&&item.label.toLowerCase()===c.label.toLowerCase()&&item.date===c.date&&Number(item.amount)===Number(c.amount)))
      return report('That expense is already recorded.');
    if(c.kind==='Commission'||c.inResults==='yes')delete c.include;
    if(await records.change(crypto.randomUUID(),c)){
      form.reset();report(inPeriod(c.date)?'Expense recorded.':'Expense recorded outside this date range.');
    }
  }
  function download(){
    const data=[['Source','Booked','Original date','Description','Original','Currency','Rate to MKD','USD to MKD','USD equivalent','MKD settlement','Category','Checks','Include in expense adjustment','Expense account','Net cost USD','Adjustment basis']];
    const applied=new Map((scope?[]:bankReview.included).map(c=>[c.key,c]));
    for(const r of bank){
      const c=applied.get('bank-charge-'+r.id);
      data.push([r.sourceLabel,r.booked,r.date,r.description,r.amount,r.currency,r.currency==='USD'?'':r.from,r.currency==='USD'?'':r.to,r.usd,r.settlementAmount,
        r.settlementOnly?'Settlement only':r.review?.activity,r.checks.join(' / '),c?'Yes':'No',c?'Shared':'',c?subtractMoney('0',c.usd):'',
        c?[c.original,c.unit,'×',c.from,'/',c.to].join(' '):'']);
    }
    for(const c of costs)data.push(['Manual expense',c.date,c.date,c.label,c.amount,'USD','','',c.amount,'',c.kind,c.repeat,
      selected.includes(c)?'Yes':'No',accounts.find(([key])=>key===c.account)?.[1]||(c.account?'Unmatched':'Shared'),selected.includes(c)?c.amount:'','Manual']);
    if(converting&&translation)for(const r of translation.entries)data.push(['CFD conversion',r.date,'',r.symbol,r.value,r.currency,r.from,r.to,r.usd,'',r.origin,'','No','CFD','','']);
    const account=accounts.find(([key])=>key===scope)?.[1]||'Combined';
    for(const [label,result] of [['Recorded result in scope',base],['Selected net costs',deduction],['Adjusted result',net]])
      data.push(['Review calculation',start,end,label,result,'USD','','','','','',result===null?'Reconciliation needed':'','',account,'','']);
    saveReport(csvText(data),'review-'+start+'-'+end+'.csv','text/csv');
  }
  return <>
    <div className="record-line">
      <label>Review from <input type="date" value={start} onChange={e=>from(e.target.value)}/></label>
      <label>Review through <input type="date" value={end} onChange={e=>to(e.target.value)}/></label>
      <button className="text-button" disabled={!records.ready||!validDay(start)||!validDay(end)||end<start} onClick={download}>Accountant CSV</button>
    </div>
    <StatementCheck sources={sources} ledger={ledger} start={start} end={end}/>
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
    <h3>Results after selected costs</h3>
    <label>Result scope <select value={scope} onChange={e=>focus(e.target.value)}>
      <option value="">All USD accounts and shared costs</option>
      {accounts.map(([key,name])=><option key={key} value={key}>{name}</option>)}
    </select></label>
    <p>{journal.length} closed options · {includeCfd?usdCloses.length:0} closed USD CFDs by Skopje date. Deposits, withdrawals and trade commissions stay outside additional costs. Account views exclude shared costs.</p>
    {!scope&&<BankAdjustments candidates={candidates.filter(c=>inPeriod(c.date))} review={bankReview} records={records}/>}
    {includeCfd&&other.length>0&&<ForeignCloses checked={translate} change={setTranslate} input={fixings} update={edit} translation={translation} error={translationError}/>}
    {includeCfd&&cfdTotals(other).map(item=><p key={item.currency}>{item.count} CFD closes · {moneyText(item.value,item.currency)} · Original statement currency</p>)}
    <strong>{checkFills?'Review unmatched or withheld IBKR records before totaling.':needsFlex&&remote===false?'IBKR records unavailable':includeCfd&&cfd===false?'CFD records unavailable':blocked?'Review blocked bank adjustments before totaling.':converting&&cfdValue===null?'Check CFD rates and close amounts before totaling.':conflicts.length?'Possible duplicate costs. Review before totaling.':net==null?'Adjusted result unavailable until trades, records and fees are complete':usd(base)+' − ('+usd(deduction)+') = '+usd(net)}</strong>
    <p>Manual deductions · {usd(sum(selected))}{!scope&&' · Bank costs less refunds '+usd(bankReview.total)}</p>
    <h3>Additional USD costs</h3>
    <form className="record-line" onSubmit={add}>
      <input type="date" name="date" aria-label="Cost date" max={today} defaultValue={today} required/>
      <input name="label" aria-label="Expense name" placeholder="Expense name" required maxLength={80}/>
      <input name="amount" aria-label="Expense amount USD" type="number" min=".01" step=".01" required placeholder="USD"/>
      <select aria-label="Expense category" name="kind">{['Market data','Platform','Subscription','Commission','Other'].map(c=><option key={c}>{c}</option>)}</select>
      <select aria-label="Recurrence" name="repeat"><option>One time</option><option>Monthly</option></select>
      <select aria-label="Expense account" name="account"><option value="">Shared</option>
        {accounts.map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select>
      <label><input type="checkbox" name="inResults" value="yes"/> Already in results</label>
      <label><input type="checkbox" name="include"  value="yes"/> Deduct once from net</label>
      <button className="button secondary" disabled={records.busy}>Record expense</button>
    </form>
    <p role="status">{records.error||message}</p>
    {monthlyCosts(costs).map(([month,c])=><p key={month}>{month} · Monthly {usd(c.recurring)} · One time {usd(c.oneTime)}</p>)}
    {costs.map(c=><div key={c.id} className="record-line">
      {c.date} · {c.label} · {usd(c.amount)} · {accounts.find(([key])=>key===c.account)?.[1]||(c.account?'Unmatched account':'Shared')} · {selected.includes(c)?'Deducted':c.inResults==='yes'?'Already counted':'Reference'}
      <Attachments records={records} scope={c.id}/>
      <button className="text-button" disabled={records.busy||records.files.some(f=>f.key===c.id)} onClick={()=>{if(confirm('Remove this expense?'))records.change(c.id,null);}}>Remove expense</button>
    </div>)}
    <TransferForecast records={records} rows={rows} today={today} report={report}/>
    <details><summary>Forecast · next three monthly payments per recurring expense</summary>
      <p>Projected from the latest payment by name. No transactions created.</p>
      {forecast([...new Map([...all].sort((a,b)=>a.date.localeCompare(b.date)).map(c=>[JSON.stringify([c.account||'',c.label.toLowerCase()]),c])).values()],today).map(c=><p key={c.id+c.date}>{c.date} · {c.label} · {usd(c.amount)}</p>)}
    </details>
  </>;
}
