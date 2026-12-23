import {RecordTable} from './RecordTable';
import {useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {activityRequest} from './PortfolioNotifications';
import {portfolioMoney as money,usePortfolioResource} from './PortfolioTools';
import {usePortfolioPrivacy} from './PortfolioPrivacy';
import {accountSummary,alignedHistory,dividendProjection,fundDisclosure,portfolioOverlap,closedImpact,saleReference,matchSaleFx} from './data/account-review.mjs';

export function HoldingsSummary({accounts,personName}){
  const rows=accounts.filter(a=>a.snapshot&&a.environment!=='demo');
  if(!rows.length)return null;
  return <section className="panel holdings-summary record-panel">
    <h2>Holdings &amp; concentration</h2>
    <RecordTable label="Holdings and concentration" rows={rows} columns={[
      ['Person / account',a=>personName(a.personId)+' '+a.label],['Holdings',a=>accountSummary(a.snapshot).held,'numeric'],
      ['Invested',a=>accountSummary(a.snapshot).invested,'numeric'],['Largest position',a=>accountSummary(a.snapshot).largest],
      ['Weight',a=>accountSummary(a.snapshot).weight,'numeric'],['Open return',a=>a.snapshot.unrealized,'numeric'],
      ['Snapshot',a=>a.snapshot.observedAt||a.snapshot.fetchedAt]
    ]}>{a=>{
      const s=a.snapshot,info=accountSummary(s);
      return <tr key={a.id}><td>{personName(a.personId)} · {a.label}</td><td>{info.held}</td>
        <td>{info.invested?.toFixed(1)??'—'}{info.invested!=null&&'%'}</td><td>{info.largest||'—'}</td>
        <td>{info.weight!=null?info.weight.toFixed(1)+'%':'—'}</td><td>{money(s.unrealized,s.currency)}</td>
        <td>{a.error?'Check sync':!info.complete?'Check totals':(s.observedAt||s.fetchedAt)?.slice(0,10)||'Unknown date'}</td>
      </tr>;
    }}</RecordTable>
    <small>Latest recorded positions per account · Weights include cash in the denominator. Missing or inconsistent balances suppress weights. Demo accounts excluded.</small>
  </section>;
}

async function readHistories(query,signal){
  const remaining=JSON.parse(query),result=[];
  async function worker(){
    while(remaining.length&&!signal.aborted){
      const [id]=remaining.shift();
      const response=await activityRequest('accounts/'+encodeURIComponent(id)+'/history?range=MAX',undefined,signal);
      if(response.accountId!==id||!Array.isArray(response.accountReturn?.valuePoints))throw Error('No matching history.');
      result.push({accountId:id,currency:response.currency,accountReturn:{valuePoints:response.accountReturn.valuePoints}});
    }
  }
  await Promise.all([worker(),worker()]);
  return result;
}

export function MatchedAccounts({accounts,name}){
  const [open,show]=useState(false),[day,choose]=useState('');
  const {journalStamp,zoneLabel}=useDisplayTime();
  const path=JSON.stringify(accounts.map(a=>[a.id,a.snapshot.currency]));
  const histories=usePortfolioResource(open&&accounts.length>=2?path:null,300000,readHistories);
  const matches=alignedHistory(accounts,histories.data||[]);
  const row=matches.find(r=>r.day===day)||matches[0];
  return <details onToggle={e=>show(e.currentTarget.open)}>
    <summary>Compare on a shared date</summary>
    <p>Latest recorded or reconstructed account value on each shared UTC date. Intraday times can differ. Balances include cash flows. No cross-account totals or FX conversion.</p>
    {accounts.length<2?<p>Choose at least two accounts.</p>:histories.busy?<p>Reading saved account dates…</p>:histories.error?
      <p>History unavailable for one or more accounts.</p>:!row?<p>No common dates. Check recorded history for all selected accounts.</p>:<>
      <label>Shared UTC date <select value={row.day} onChange={e=>choose(e.target.value)}>{matches.map(r=><option key={r.day}>{r.day}</option>)}</select></label>
      {row.points.map((p,i)=><p key={p.id}>{name(accounts[i])} · {money(p.value,p.currency)} · {journalStamp(p.at)} {zoneLabel} · {p.estimated?'Reconstructed':'Recorded'}</p>)}
    </>}
  </details>;
}

export function FundOverlap({accounts,personName}){
  const [date,set]=useState(''),[input,type]=useState(''),[disclosure,apply]=useState(null),[error,tell]=useState('');
  const rows=disclosure?portfolioOverlap(accounts,disclosure):[];
  const today=new Date().toISOString().slice(0,10);
  return <details>
    <summary>ETF constituents &amp; direct holdings</summary>
    <p>Paste published fund weights as three comma-separated fields per line. Enter ETF ISIN, constituent ISIN and percent without a % sign. Data stays in this open window.</p>
    <label>Disclosure date <input type="date" max={today} value={date} onChange={e=>{set(e.target.value);apply(null);}}/></label>
    <textarea aria-label="Fund disclosure rows" value={input} rows={3} maxLength={200000} onChange={e=>{type(e.target.value);apply(null);}}/>
    <button className="button secondary" onClick={()=>{
      try{apply(fundDisclosure(input,date,today));tell('');}catch(err){tell(err.message);}
    }}>Calculate overlap</button>
    {error&&<p role="alert">{error}</p>}
    {disclosure&&<><p>{disclosure.date} · {disclosure.rows.length} supplied weights · {rows.length} direct matches</p>
      {rows.map((r,i)=><p key={i}>{personName(r.person)} · {r.name} ({r.security}) · Direct {money(r.direct,r.currency)} · Estimated through {r.fund} at {r.weight}% · {money(r.indirect,r.currency)}</p>)}
    </>}
    <small>Only supplied ISINs with matching owner and account currency are compared. Uses latest snapshot values. Coverage and dates depend on the supplied disclosure.</small>
  </details>;
}

export function ContributionGroups({rows}){
  const privacy=usePortfolioPrivacy();
  if(privacy.privateMode||!rows?.length)return null;
  return <ImpactTable rows={rows}/>;
}

function ImpactTable({rows}){
  const [input,type]=useState(''),[report,apply]=useState(null),[error,tell]=useState('');
  const pending=rows.flatMap(row=>row.pending||[]);
  const provided=report?.rows===rows?report.values:new Map();
  const items=rows.map(r=>({...r,closed:closedImpact(r,provided)}));
  const cols=[['Sector',r=>r.sector],['Tickers',r=>r.tickers?.join(', ')],['Price / result',r=>r.instrumentCurrency+' / '+r.currency],
    ['Combined',r=>r.total,'numeric'],['Open FX',r=>r.fx,'numeric'],['Closed FX',r=>r.closed.value,'numeric']];
  return <details className="perf-details"><summary>Sector contributions &amp; currency impact</summary>
    <RecordTable label="Sector contributions and currency impact" columns={cols} rows={items}>
      {row=><tr key={row.key}>
        <td>{row.sector}</td><td>{row.tickers?.join(', ')}</td><td>{row.instrumentCurrency} / {row.currency}</td>
        <td>{money(row.total,row.currency)}</td>
        <td>{row.foreign>0?<>{money(row.fx,row.currency)} · {row.covered}/{row.foreign} positions</>:'—'}</td>
        <td>{row.foreignSales>0?<>{money(row.closed.value,row.currency)} · {row.closed.covered}/{row.foreignSales} sales
          {row.closed.fromStatement>0&&' · '+row.closed.fromStatement+' from supplied records'}</>:'—'}
          {row.unknownPairs>0&&<small> · {row.unknownPairs} sales without a verified currency pair</small>}</td>
      </tr>}
    </RecordTable>
    <p>Current desk sectors use exact listings from holdings and recorded executions. Unknown or conflicting listings stay unclassified. Returns are grouped by trading and result currencies. FX impact is shown separately and never added to returns.</p>
    <small>Only complete FX amounts are shown. A dash can mean same-currency, missing coverage or no positions. Conversion charges do not establish the FX portion of a sale.</small>
    {pending.length>0&&<details>
      <summary>Match closed FX from a broker statement · {pending.length} eligible sales</summary>
      <p>Use only signed FX impact explicitly supplied in the result currency. Each comma-separated row contains broker account, fill ID, UTC time, ticker, price currency, result currency, realized result and FX impact. Keep the first seven fields unchanged. Omit sales without an FX amount.</p>
      <button type="button" className="text-button" onClick={()=>{
        type(pending.slice(0,1500).map(r=>saleReference(r)+',').join('\n'));tell('');apply(null);
      }}>Load unmatched rows</button>
      {pending.length>1500&&<small> First 1,500 references shown in the template.</small>}
      <textarea aria-label="Supplemental closed FX amounts" rows={4} value={input} maxLength={250000}
        onChange={e=>{type(e.target.value);tell('');apply(null);}}/>
      <button type="button" className="button secondary" onClick={()=>{
        try{apply({rows,values:matchSaleFx(rows,input)});tell('');}catch(e){tell(e.message);}
      }}>Match statement</button>
      {error&&<p role="alert">{error}</p>}
      {!!provided.size&&<p role="status">{provided.size} statement amounts matched.</p>}
      <small>Temporary comparison only. Refreshing history clears supplemental amounts. Reported execution results are unchanged.</small>
    </details>}
  </details>;
}

function Forecast({item,today}){
  const [frequency,select]=useState(''),[first,choose]=useState(item.events.find(e=>e.type==='Dividend payment')?.date||'');
  const [manual,set]=useState('');
  const estimate=item.forecast;
  const annual=manual?Number(manual):estimate?.annual;
  const rows=dividendProjection(first,annual,estimate?.quantity,+frequency,today);
  return <>
    <p>Annual rate per share · {estimate?.annual!=null?money(estimate.annual,estimate.currency)+' · Yahoo Finance · '+item.status:'No published rate'}</p>
    <div className="record-line">
      <label>Personal annual rate per share ({estimate.currency})<input value={manual} type="number" step="any" min="0" onChange={e=>set(e.target.value)}/></label>
      <label>First estimated payment <input type="date" min={today} value={first} onChange={e=>choose(e.target.value)}/></label>
      <label>Payments per year <select value={frequency} onChange={e=>select(e.target.value)}>
        <option value="">Choose frequency</option>{[1,2,4,12].map(n=><option key={n}>{n}</option>)}</select></label>
    </div>
    {rows.length>0&&<><p>{manual?'Personal estimate':'Rate-based estimate'} · Gross annual {money(annual*estimate.quantity,estimate.currency)}</p>
      {rows.map(r=><p key={r.date}>{r.date} · Estimated {money(r.value,estimate.currency)}</p>)}</>}
  </>;
}
export function DividendForecast({items,today}){
  const privacy=usePortfolioPrivacy(),[ticker,choose]=useState('');
  const eligible=items.filter(r=>r.forecast);
  const current=eligible.find(h=>h.ticker===ticker)||eligible[0];
  if(privacy.privateMode)return null;
  return <details className="hc-unavailable record-panel">
    <summary>Estimated dividends · separate from published dates</summary>
    {current?<><label>Holding <select value={current.ticker} onChange={e=>choose(e.target.value)}>
      {eligible.map(h=><option key={h.ticker}>{h.ticker}</option>)}</select></label>
      <Forecast item={current} today={today} key={current.ticker}/>
    </>:<p>No eligible positions with a verified currency and quantity.</p>}
    <small>Assumes unchanged shares and equal payments at the selected cadence. A published payment date can seed the first estimate. Excludes taxes, FX changes and dividend eligibility checks.</small>
  </details>;
}
