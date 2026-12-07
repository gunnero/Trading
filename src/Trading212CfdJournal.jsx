import {Fragment,useEffect,useId,useMemo,useRef,useState} from 'react';
import {ArrowDownRight,CaretLeft,CaretRight,LockKey} from '@phosphor-icons/react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {JournalFilters} from './JournalDashboard';
import {PortfolioPrivacyControls,usePortfolioPrivacy} from './PortfolioPrivacy';
import Trading212CfdPerformance from './Trading212CfdPerformance';
import Trading212CfdReplay from './Trading212CfdReplay';
import {journalDateInRange,journalDay,journalPeriodRange} from './data/journal.mjs';
import './broker-journal.css';
import './trading212-cfd.css';

const types=[
  ['Closed position','Closed positions'],['Order','Orders'],['Transaction','Cash transactions'],
  ['Overnight interest','Overnight interest'],['Interest on cash','Interest on cash'],
];
const resultKey='Total result (account currency)',amountKey='Amount (account currency)';
const entryPrice='Average price (instrument currency)',exitPrice='Close price (instrument currency)',executionPrice='Executed price (instrument currency)';
const count=value=>value.toLocaleString();
const compact=value=>value?.includes('.')?value.replace(/0+$/,'').replace(/\.$/,''):value;

async function cfdRequest(params,signal){
  const response=await apiFetch('/api/journal/trading212-cfd?'+params,{signal});
  if(!response.ok)throw Error('Trading 212 CFD history could not be loaded.');
  return response.json();
}

export default function Trading212CfdJournal(){
  const privacy=usePortfolioPrivacy(),{clockDate,clockTime,journalStamp,zoneLabel}=useDisplayTime();
  const privacyId=useId(),recordsRef=useRef(null),today=journalDay(Date.now());
  const [type,setType]=useState(types[0][0]),[search,setSearch]=useState(''),[query,setQuery]=useState('');
  const [offset,setOffset]=useState(0),[expanded,setExpanded]=useState(null),[showPrivacy,setShowPrivacy]=useState(false);
  const [period,setPeriod]=useState('all'),[customRange,setCustomRange]=useState(null),[calendarMonth,setCalendarMonth]=useState('');
  const [day,setDay]=useState(''),[symbol,setSymbol]=useState(''),[selectedCurrency,setCurrency]=useState('');
  const [history,setHistory]=useState(null);
  const [view,setView]=useState(null);
  const closes=useMemo(()=>history?.data?.closes.map(row=>({...row,date:journalDay(row.at)}))||[],[history]);
  const summary=history?.data?.summary||view?.data?.summary||[];
  const totalRecords=summary.reduce((total,row)=>total+row.records,0);
  const first=totalRecords?Math.min(...summary.map(row=>row.first)):null,last=totalRecords?Math.max(...summary.map(row=>row.last)):null;
  const currencies=[...new Set(summary.map(row=>row.currency))].sort();
  const currency=selectedCurrency||closes.at(-1)?.currency||currencies[0]||'';
  const range=journalPeriodRange(period,today,customRange);
  const savedMonths=useMemo(()=>[...new Set(closes.map(row=>row.date.slice(0,7)))],[closes]);
  const month=calendarMonth||closes.at(-1)?.date.slice(0,7)||today.slice(0,7);
  const rangeCloses=useMemo(()=>closes.filter(row=>row.currency===currency&&(!symbol||row.symbol===symbol)&&journalDateInRange(row.date,range)),
    [closes,currency,symbol,range.from,range.to]);
  const params=new URLSearchParams({type,query,offset,symbol,currency,from:day||range.from,to:day||range.to}).toString();

  useEffect(()=>{
    const controller=new AbortController();
    cfdRequest('view=performance',controller.signal).then(data=>{
      if(!controller.signal.aborted)setHistory({data});
    }).catch(error=>{if(!controller.signal.aborted)setHistory({error:error.message});});
    return ()=>controller.abort();
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    cfdRequest(params,controller.signal).then(data=>{
      if(!controller.signal.aborted)setView({params,data});
    }).catch(error=>{if(!controller.signal.aborted)setView({params,error:error.message});});
    return ()=>controller.abort();
  },[params]);
  const current=view?.params===params?view:null,data=current?.data;
  const closed=type===types[0][0],orders=type==='Order',activity=!closed&&!orders;
  const money=(value,currency)=>value===undefined?'—':privacy.money(Number(value),currency);
  const price=(value,currency)=>privacy.hideBalances?'••••':value===undefined?'—':`${compact(value)} ${currency||''}`;
  function resetPage(){
    setOffset(0);setExpanded(null);
  }
  function selectPeriod(value,dates=customRange){
    const next=journalPeriodRange(value,today,dates);
    if(!next)return false;
    if(value==='custom')setCustomRange(dates);
    setCalendarMonth(next.to.slice(0,7));
    setPeriod(value);setDay('');resetPage();
    return true;
  }
  function selectMonth(value){
    if(period===month)selectPeriod(value);
    else{setCalendarMonth(value);setDay('');resetPage();}
  }
  function selectDay(value){
    setDay(value);resetPage();
    if(value){setType(types[0][0]);setSearch('');setQuery('');}
  }
  function viewRecords(){
    recordsRef.current?.focus({preventScroll:true});
    recordsRef.current?.scrollIntoView({block:'start'});
  }
  return <section className="bj-journal cfd-journal" aria-label="Trading 212 CFD history">
    <div className="bj-source">
      <p>Trading 212 CSV history{totalRecords>0&&` · ${count(totalRecords)} records · ${clockDate(first)} to ${clockDate(last)}`}</p>
      <div>
        <button type="button" className="text-button cfd-view-records" onClick={viewRecords}>View records <ArrowDownRight size={13}/></button>
        <button className="icon-button" title="Privacy settings" aria-label="Privacy settings" aria-expanded={showPrivacy} aria-controls={privacyId} onClick={()=>setShowPrivacy(!showPrivacy)}><LockKey/></button>
      </div>
    </div>
    {showPrivacy&&<div id={privacyId}><PortfolioPrivacyControls/></div>}
    <div className="cfd-dashboard-filters">
      {currencies.length>1&&<label className="cfd-currency">Account currency<select value={currency} onChange={event=>{setCurrency(event.target.value);setDay('');resetPage();}}>
        {currencies.map(value=><option key={value}>{value}</option>)}
      </select></label>}
      <JournalFilters managed month={month} period={period} today={today} range={range} customRange={customRange}
        onPeriod={selectPeriod} filterMonths={savedMonths} filterSymbols={history?.data?.symbols}
        symbol={symbol} onSymbol={value=>{setSymbol(value);setDay('');resetPage();}} day={day} onClearDay={()=>selectDay('')}/>
    </div>
    {history?.error&&<p role="alert" className="amber">{history.error}</p>}
    {!history&&<p role="status">Loading CFD performance…</p>}
    {closes.length>0&&(privacy.hideBalances?<p className="jt-fee-note">P/L charts are hidden by your privacy settings.</p>:
      <Trading212CfdPerformance closes={rangeCloses} currency={currency} range={range} month={month} limitMonths={period!==month}
        onMonth={selectMonth} day={day} onDay={selectDay}/>)}
    <section className="jt-results journal-trades cfd-records" ref={recordsRef} tabIndex={-1} aria-label="CFD records">
    <header><h2>CFD records</h2>{data&&<small>{count(data.total)} records{day?` · ${day}`:''}</small>}</header>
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
      <div className="jt-table-wrap cfd-table" role="region" aria-label="CFD records table" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Date ({zoneLabel})</th><th scope="col">{activity?'Activity':'Instrument'}</th>
            <th scope="col">{activity?'Amount':orders?'Order status':'Position'}</th>
            {closed&&<th scope="col">Entry / exit</th>}
            {!activity&&<th scope="col">{orders?'Executed price':'Reported P/L'}</th>}<th scope="col">Record</th>
          </tr></thead>
          <tbody>{data.items.map(({id,at,fields})=><Fragment key={id}>
            <tr>
              <td data-label={`Date (${zoneLabel})`}><time dateTime={new Date(at).toISOString()}>{clockDate(at)} {clockTime(at,true)}</time></td>
              <td data-label={activity?'Activity':'Instrument'}>{activity?(fields['Transaction type']||fields.Symbol||type):<><strong>{fields.Symbol}</strong>{fields.Instrument!==fields.Symbol&&<small>{fields.Instrument}</small>}</>}</td>
              <td data-label={activity?'Amount':orders?'Order status':'Position'}>{activity?money(fields[amountKey],fields['Account currency']):orders?fields.Status:
                <><span className={`jt-side ${fields.Direction==='Buy'?'jt-buy':fields.Direction==='Sell'?'jt-sell':''}`}>{fields.Direction==='Buy'?'Long':fields.Direction==='Sell'?'Short':fields.Direction||'—'}</span>
                  {fields.Units&&<small>{privacy.hideBalances?'••••':compact(fields.Units)} units</small>}</>}</td>
              {closed&&<td data-label="Entry / exit">{price(fields[entryPrice],fields['Instrument currency'])} → {price(fields[exitPrice],fields['Instrument currency'])}</td>}
              {!activity&&<td data-label={orders?'Executed price':'Reported P/L'} className={!orders&&!privacy.hideBalances?(Number(fields[resultKey])>0?'green':Number(fields[resultKey])<0?'red':''):undefined}>
                {orders?price(fields[executionPrice],fields['Instrument currency']):money(fields[resultKey],fields['Account currency'])}</td>}
              <td className="jt-row-actions"><button className="text-button" type="button" disabled={privacy.privateMode} aria-expanded={!privacy.privateMode&&expanded===id} onClick={()=>setExpanded(expanded===id?null:id)}>{expanded===id&&!privacy.privateMode?'Hide details':'Details'}</button></td>
            </tr>
            {expanded===id&&!privacy.privateMode&&<tr className="cfd-detail-row"><td colSpan={activity?4:closed?6:5}>
              {closed&&<dl className="cfd-details cfd-position-details">
                <div><dt>Position opened ({zoneLabel})</dt><dd>{journalStamp(fields['Date opened (UTC)'].replace(' ','T'))}</dd></div>
                <div><dt>Close recorded ({zoneLabel})</dt><dd>{journalStamp(at)}</dd></div>
                <div><dt>Average entry price</dt><dd>{price(fields[entryPrice],fields['Instrument currency'])}</dd></div>
                <div><dt>Close price</dt><dd>{price(fields[exitPrice],fields['Instrument currency'])}</dd></div>
              </dl>}
              {closed&&<Trading212CfdReplay record={id} fields={fields}/>}
              <dl className="cfd-details">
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
    </section>
  </section>;
}
