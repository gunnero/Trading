import {Fragment,useEffect,useState} from 'react';
import {CaretLeft,CaretRight,LockKey} from '@phosphor-icons/react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {PortfolioPrivacyControls,usePortfolioPrivacy} from './PortfolioPrivacy';
import './broker-journal.css';
import './trading212-cfd.css';

const types=[
  ['Closed position','Closed positions'],['Order','Orders'],['Transaction','Cash transactions'],
  ['Overnight interest','Overnight interest'],['Interest on cash','Interest on cash'],
];
const resultKey='Total result (account currency)',amountKey='Amount (account currency)';
const count=value=>value.toLocaleString();

export default function Trading212CfdJournal(){
  const privacy=usePortfolioPrivacy(),{clockDate,clockTime,zoneLabel}=useDisplayTime();
  const [type,setType]=useState(types[0][0]),[search,setSearch]=useState(''),[query,setQuery]=useState('');
  const [offset,setOffset]=useState(0),[expanded,setExpanded]=useState(null),[showPrivacy,setShowPrivacy]=useState(false);
  const [view,setView]=useState(null);
  const params=new URLSearchParams({type,query,offset}).toString();
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      try{
        const response=await apiFetch('/api/journal/trading212-cfd?'+params,{signal:controller.signal});
        if(!response.ok)throw Error('The CFD history could not be loaded.');
        const data=await response.json();
        if(!controller.signal.aborted)setView({params,data});
      }catch(error){if(!controller.signal.aborted)setView({params,error:error.message});}
    }
    load();
    return ()=>controller.abort();
  },[params]);
  const current=view?.params===params?view:null,data=current?.data;
  const summary=view?.data?.summary||[];
  const totalRecords=summary.reduce((total,row)=>total+row.records,0);
  const first=totalRecords?Math.min(...summary.map(row=>row.first)):null,last=totalRecords?Math.max(...summary.map(row=>row.last)):null;
  const results=summary.filter(row=>row.type===types[0][0]);
  const closed=type===types[0][0],orders=type==='Order',activity=!closed&&!orders;
  const money=(value,currency)=>value===undefined?'—':privacy.money(Number(value),currency);
  function resetPage(){
    setOffset(0);setExpanded(null);
  }
  return <section className="bj-journal cfd-journal" aria-label="Trading 212 CFD history">
    <div className="bj-source">
      <p>Trading 212 CSV history{totalRecords>0&&` · ${count(totalRecords)} records · ${clockDate(first)} to ${clockDate(last)}`}</p>
      <button className="icon-button" title="Privacy settings" aria-label="Privacy settings" aria-expanded={showPrivacy} aria-controls="cfd-privacy" onClick={()=>setShowPrivacy(!showPrivacy)}><LockKey/></button>
    </div>
    {showPrivacy&&<div id="cfd-privacy"><PortfolioPrivacyControls/></div>}
    {results.length>0&&<div className="cfd-results">
      <span><strong>{count(results.reduce((total,row)=>total+row.records,0))}</strong> closed-position records</span>
      <span>Reported P/L {results.map(row=><strong className={privacy.hideBalances?'':row.result<0?'red':'green'} key={row.currency}>{privacy.money(row.result/100,row.currency)} {privacy.hideBalances?'':row.currency}</strong>)}</span>
    </div>}
    <form className="cfd-filters" role="search" onSubmit={event=>{event.preventDefault();setQuery(search.trim());resetPage();}}>
      <label>Record type<select value={type} onChange={event=>{setType(event.target.value);resetPage();}}>
        {types.map(([key,label])=>{const records=summary.filter(row=>row.type===key).reduce((sum,row)=>sum+row.records,0);return <option key={key} value={key}>{label}{totalRecords>0?` (${count(records)})`:''}</option>;})}
      </select></label>
      <label>Search records<input value={search} onChange={event=>setSearch(event.target.value)} maxLength={80} placeholder="Symbol, name, ID or status"/></label>
      <button className="button outline">Search</button>
      {query&&<button className="button outline" type="button" onClick={()=>{setSearch('');setQuery('');resetPage();}}>Clear search</button>}
    </form>
    {current?.error&&<p role="alert" className="amber">{current.error}</p>}
    {!current&&<p role="status">Loading CFD records…</p>}
    {data&&!data.items.length&&<p className="bj-empty">{totalRecords?'No CFD records match this selection.':'No Trading 212 CFD exports have been imported yet.'}</p>}
    {data?.items.length>0&&<>
      <div className="cfd-table" role="region" aria-label="CFD records table" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Date ({zoneLabel})</th><th scope="col">{activity?'Activity':'Instrument'}</th>
            <th scope="col">{activity?'Amount':orders?'Order status':'Position'}</th>
            {!activity&&<th scope="col">{orders?'Executed price':'Reported P/L'}</th>}<th scope="col">Record</th>
          </tr></thead>
          <tbody>{data.items.map(({id,at,fields})=><Fragment key={id}>
            <tr>
              <td><time dateTime={new Date(at).toISOString()}>{clockDate(at)} {clockTime(at,true)}</time></td>
              <td>{activity?(fields['Transaction type']||fields.Symbol||type):<><strong>{fields.Symbol}</strong><small>{fields.Instrument}</small></>}</td>
              <td>{activity?money(fields[amountKey],fields['Account currency']):orders?fields.Status:(fields.Direction==='Buy'?'Long':fields.Direction==='Sell'?'Short':fields.Direction||'—')}</td>
              {!activity&&<td>{orders?(privacy.hideBalances?'••••':fields['Executed price (instrument currency)']?`${fields['Executed price (instrument currency)']} ${fields['Instrument currency']||''}`:'—'):money(fields[resultKey],fields['Account currency'])}</td>}
              <td><button className="button outline" type="button" disabled={privacy.privateMode} aria-expanded={!privacy.privateMode&&expanded===id} onClick={()=>setExpanded(expanded===id?null:id)}>{expanded===id&&!privacy.privateMode?'Hide details':'Details'}</button></td>
            </tr>
            {expanded===id&&!privacy.privateMode&&<tr><td colSpan={activity?4:5}><dl className="cfd-details">
              {Object.entries(fields).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
            </dl></td></tr>}
          </Fragment>)}</tbody>
        </table>
      </div>
      <div className="bj-pagination">
        <span>{count(offset+1)}–{count(offset+data.items.length)} of {count(data.total)} records</span>
        <button className="icon-button" aria-label="Previous records" disabled={!offset} onClick={()=>{setExpanded(null);setOffset(Math.max(0,offset-data.limit));}}><CaretLeft/></button>
        <button className="icon-button" aria-label="Next records" disabled={offset+data.limit>=data.total} onClick={()=>{setExpanded(null);setOffset(offset+data.limit);}}><CaretRight/></button>
      </div>
    </>}
    {totalRecords>0&&<p className="bj-coverage">Reported P/L uses the export’s Total result field. Individual interest and cash entries are available in their own record views.</p>}
  </section>;
}
