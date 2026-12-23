import {useEffect,useMemo,useState} from 'react';
import {apiFetch} from './auth-client';
import {RecordTable} from './RecordTable';
import {Attachments} from './PrivateRecords';
import {saveReport,printReport} from './DeskLibrary';
import {csvText,excelXml} from './data/statement.mjs';
import {journalDay,money,optionPremium} from './data/journal.mjs';
import {marketDay} from './data/calendar.mjs';
import {reviewKey} from './data/review-stats.mjs';
import {cfdAccounts,inMonth,openingLots,positionRuns,reconciliation,reviewProgress,questions,statementRows} from './data/journal-insights.mjs';
import {useDisplayTime} from './DisplayTime';

export function AdditionalFields({records,values,change}){
  const template=records.entries.find(entry=>entry.key==='personal-fields')?.value?.extra;
  const [message,notify]=useState('');
  const fields=questions(values.extra);
  function update(rows){
    notify('');
    change({...values,extra:JSON.stringify(rows)});
  }
  return <details>
    <summary>Personal fields · {fields.length}/6</summary>
    {fields.map((row,i)=><div className="record-line" key={i}>
      <label>Field {i+1}<input value={row.label==='New field'?'':row.label} maxLength={80} placeholder="Question or rating"
        onChange={e=>update(fields.map((item,j)=>i===j?{...item,label:e.target.value||'New field'}:item))}/></label>
      <label>Response {i+1}<input value={row.answer} maxLength={300}
        onChange={e=>update(fields.map((item,j)=>i===j?{...item,answer:e.target.value}:item))}/></label>
      <button className="text-button" type="button" onClick={()=>update(fields.filter((_,j)=>i!==j))}>Remove field</button>
    </div>)}
    <div className="record-line">
      <button type="button" className="text-button" disabled={fields.length>=6} onClick={()=>update([...fields,{label:'New field',answer:''}])}>Add field</button>
      <button type="button" className="text-button" disabled={records.busy||!fields.length||fields.some(row=>row.label==='New field')}
        onClick={async()=>{if(await records.change('personal-fields',{extra:JSON.stringify(fields.map(({label})=>({label,answer:''})))}))notify('Saved field names for reuse.');}}>Save as template</button>
      {template&&<button type="button" className="text-button" disabled={!!fields.length} onClick={()=>update(questions(template))}>Use saved fields</button>}
      {message&&<small role="status">{message}</small>}
    </div>
  </details>;
}

function ExportButtons({rows,name}){
  const [error,report]=useState(false);
  return <div className="record-line">
    <span>{rows.length-1} rows</span>
    <button type="button" disabled={rows.length<2} className="text-button" onClick={()=>saveReport(csvText(rows),name+'.csv','text/csv')}>CSV</button>
    <button type="button" disabled={rows.length<2} className="text-button" onClick={()=>saveReport(excelXml(rows),name+'.xml','application/xml')}>Excel XML</button>
    <button type="button" disabled={rows.length<2} className="text-button" onClick={()=>report(!printReport('Journal · '+name,rows.map(row=>row.join(' | ')).join('\n\n')))}>Print / PDF</button>
    {error&&<small role="alert">Allow the print window to open and try again.</small>}
  </div>;
}

export function Statement({trades,records,month}){
  const [options,set]=useState({include:true,clock:'UTC',details:false,process:false,status:'all',ticker:''});
  const change=(k,v)=>set({...options,[k]:v});
  return <details>
    <summary>Export account statement · {month}</summary>
    <div className="record-line">
      <label>Instrument<select value={options.ticker} onChange={e=>change('ticker',e.target.value)}>
        <option value="">All tickers</option>{[...new Set(trades.map(t=>t.symbol))].sort().map(symbol=><option key={symbol}>{symbol}</option>)}
      </select></label>
      <label>Records<select value={options.status} onChange={e=>change('status',e.target.value)}>
        <option value="all">All</option><option value="open">Open</option><option value="closed">Closed</option>
      </select></label>
      <label>Timestamp zone<select value={options.clock} onChange={e=>change('clock',e.target.value)}><option>UTC</option><option>Skopje</option></select></label>
      {[['include','Include account'],['details','Include order and execution IDs'],['process','Include private review and notes']].map(([key,label])=>
        <label key={key}><span><input type="checkbox" checked={options[key]} onChange={e=>change(key,e.target.checked)}/> {label}</span></label>)}
    </div>
    <small>Journal records grouped by Skopje month. Unavailable amounts stay blank. Exported identifiers or notes may contain personal information.</small>
    <ExportButtons name={'journal-'+month} rows={statementRows(trades,records.entries,options)}/>
  </details>;
}

export function Documents({records,month,groups}){
  const [day,select]=useState(month+'-01'),[term,search]=useState(''),[open,toggle]=useState(false);
  const names=new Map(groups.flatMap(group=>group.trades.map(t=>[reviewKey(t),journalDay(t.entryAt)+' · '+t.firm+' · '+t.account+' · '+t.symbol+' '+t.strike+' '+t.optionType])));
  const label=file=>names.get(file.key)||(file.key.startsWith('session-')?'Session · '+file.key.slice(8):file.key.startsWith('month-')?'Monthly review · '+file.key.slice(6,13):file.key.startsWith('skipped-')?'Skipped setups · '+file.key.slice(8):'Earlier record');
  const files=records.files.filter(file=>(label(file)+' '+file.label).toLowerCase().includes(term.toLowerCase()));
  return <details onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>Documents · {records.files.length} in journal</summary>
    {open&&<>
    <label>Find by trade, session or filename <input type="search" value={term} onChange={e=>search(e.target.value)}/></label>
    {files.map(file=><div key={file.id} className="record-line">
      <span>{label(file)} · {Math.ceil(file.size/1024)} KB</span>
      <button className="text-button" onClick={()=>records.download(file)}>Download {file.label}</button>
    </div>)}
    <label>Session date · Skopje <input type="date" value={day} onChange={e=>select(e.target.value)}/></label>
    {day&&day.startsWith(month+'-')?<Attachments records={records} scope={'session-'+day}/>:<small>Choose a date in {month}.</small>}
    </>}
  </details>;
}

function CfdAssignment({groups,records}){
  const [picked,choose]=useState([]),[label,name]=useState(''),[notice,note]=useState('');
  const rows=groups.flatMap(g=>g.rows.map(row=>({...row,label:g.account}))).filter(r=>!r.account&&r.reference);
  if(!rows.length)return null;
  async function assign(value){
    if(!picked.length||picked.length>60||!await records.change('cfd-group-'+crypto.randomUUID(),{label:value,references:picked.join(',')}))return;
    note(picked.length+' closes updated.');choose([]);name('');
  }
  return <details>
    <summary>Assign CFD account labels · {picked.length} selected</summary>
    <p>Check the statement and select up to 60 closes from the same account. Labels stay in your private review records. Supplied account IDs take precedence.</p>
    <div className="record-line">
      <label>Account label<input value={label} maxLength={60} disabled={records.busy} onChange={e=>name(e.target.value)}/></label>
      <button className="text-button" type="button" disabled={records.busy||!picked.length||!label.trim()} onClick={()=>assign(label.trim())}>Assign selected</button>
      <button className="text-button" type="button" disabled={records.busy||!picked.length} onClick={()=>assign('')}>Remove selected labels</button>
      {notice&&<small role="status">{notice}</small>}
    </div>
    <RecordTable label="CFD account labels" columns={[['Account',r=>r.label||'Unassigned'],['Order ID',r=>r.orderId],['Ticker',r=>r.symbol],['Closed UTC',r=>new Date(r.at).toISOString()],['Result',r=>r.result/100,'numeric']]} rows={rows}>
      {r=><tr key={r.reference}>
        <td><label><input type="checkbox" checked={picked.includes(r.reference)} disabled={records.busy||picked.length>=60&&!picked.includes(r.reference)}
          onChange={e=>{note('');choose(e.target.checked?[...picked,r.reference]:picked.filter(v=>v!==r.reference));}}/> {r.label||'Unassigned'}</label></td>
        <td>{r.orderId||'—'}</td><td>{r.symbol}</td><td>{new Date(r.at).toISOString()}</td><td>{(r.result/100).toFixed(2)} {r.currency}</td>
      </tr>}
    </RecordTable>
  </details>;
}

export function OtherSources({month,flex,cfd,records}){
  const unmatched=flex?.unmatched?.filter(row=>journalDay(row.at).startsWith(month))||[];
  const lifecycle=flex?.lifecycleReview||[];
  const groups=cfdAccounts(cfd?.closes||[],month,records.entries);
  const {journalStamp,zoneLabel}=useDisplayTime();
  return <>
    {flex&&<details>
      <summary>IBKR reconciliation · {unmatched.length} unmatched exits this month · {lifecycle.length} contracts requiring review across imports</summary>
      {unmatched.map((row,i)=><p key={i}>{row.symbol} · {row.quantity} unmatched · {journalStamp(row.at)} {zoneLabel} · {row.executionId||'No execution ID'}</p>)}
      {lifecycle.map(row=><p key={row.contractId}>{row.symbol} · Contract {row.contractId} · {row.events.join(', ')}</p>)}
      <small>Compare these records with the original Flex statement. Unmatched fills and withheld contracts are excluded from results.</small>
    </details>}
    <article><strong>Trading 212 · CFD statements</strong>
      {cfd===false?<p>CFD history unavailable.</p>:!cfd?<p>Loading statements…</p>:!groups.length?<p>No CFD closes this month.</p>:<>
        <p>Results stay separate by account, label source and currency. Unassigned closes have no combined total.</p>
        <CfdAssignment groups={groups} records={records}/>
        {groups.map(({key,currency,rows,reported,origin,account})=><details key={key}>
          <summary>{origin} {account} · {currency} · {rows.length} closed{reported!==null&&' · '+reported.toFixed(2)+' reported'}</summary>
          <ExportButtons name={'cfd-'+currency+'-'+month} rows={[['Source','Account','Ticker','Opened UTC','Closed UTC','Currency','Reported result'],...rows.map(r=>[origin,account,r.symbol,new Date(r.opened).toISOString(),new Date(r.at).toISOString(),currency,r.result/100])]}/>
        </details>)}
      </>}
    </article>
  </>;
}

export function ProcessSummary({trades,records,basis}){
  const {completed,graded,met,streak,record,emotions}=reviewProgress(trades,records.entries,basis);
  return <details>
    <summary>Review progress · {completed} completed · {streak} consecutive exit days fully reviewed</summary>
    <p>Longest streak this month · {record} exit days. {met} of {graded} personal grades reached 80%.</p>
    <small>A completed process review has at least one response. Only recorded exit days count. Emotions are self-reported.</small>
    {emotions.length>0&&<div className="record-table"><table>
      <thead><tr><th>Emotion</th><th>Closes</th><th>Mean hold</th><th>Mean grade</th><th>Mean {basis}</th></tr></thead>
      <tbody>{emotions.map(row=><tr key={row.name}>
        <td>{row.name}</td><td>{row.count}</td><td>{(row.minutes/row.count).toFixed(1)} min</td>
        <td>{row.graded?(row.score/row.graded).toFixed(1)+'% ('+row.graded+')':'—'}</td><td>{money(row.pnl/row.count)}</td>
      </tr>)}</tbody>
    </table></div>}
  </details>;
}

export function ResolveRecords({trades,duplicates}){
  const rows=reconciliation(trades);
  const {journalStamp,zoneLabel}=useDisplayTime();
  return <details>
    <summary>Reconcile · {duplicates.length} duplicates excluded · {rows.length} entries to check</summary>
    {duplicates.map((t,i)=><p key={i}>Repeated ID or execution · {t.symbol} · {journalStamp(t.entryAt)} {zoneLabel}</p>)}
    {rows.map(({trade,issues})=><p key={trade.id}>{trade.symbol} · {journalStamp(trade.entryAt)} {zoneLabel} · {issues.join(' · ')}</p>)}
    <small>Open positions may be intentional. Possible duplicates with ambiguous IDs remain in the totals until reconciled in the source.</small>
  </details>;
}

function Timeline({lot,records,verified}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const [extra,set]=useState(null);
  const first=lot.rows[0],last=lot.exited.at(-1);
  useEffect(()=>{
    const life=new AbortController();
    const read=async path=>{
      const reply=await apiFetch(path,{signal:AbortSignal.any([life.signal,AbortSignal.timeout(10000)])});
      if(!reply.ok)throw Error();
      return reply.json();
    };
    const trade=last||first;
    Promise.allSettled([read('/api/desk/setup-alerts'),verified.has(trade)?read('/api/options/execution-review?'+new URLSearchParams({trade:trade.id})):null])
      .then(([alerts,execution])=>{
        if(life.signal.aborted)return;
        const result=execution.value;
        set({alerts:alerts.value?.alerts,fill:result&&trade.id===result.id&&trade.entryAt===result.entryAt&&trade.exitAt===result.exitAt?result:null});
      });
    return ()=>life.abort();
  },[lot,verified]);
  const timed=lot.events?lot.events.map((row,i)=>({at:row.at,
    label:(row.entry?i?'Scale in':'Entry':row.remaining?'Partial exit':'Final exit')+' · '+row.quantity+' × '+optionPremium(row.price)+' · '+row.remaining+' remaining'
  })):[{at:Date.parse(first.entryAt),label:'Entry · '+lot.total+' × '+optionPremium(first.entryPrice)}];
  for(const row of extra?.fill?.plans||[])timed.push({at:row.created,label:'Matching pre-entry plan · '+row.quantity+' × '+optionPremium(row.entry)+' · '+row.note});
  for(const row of extra?.fill?.notes||[])timed.push({at:row.at,label:'Contract note · '+[row.reason,row.mood,row.waiting].filter(Boolean).join(' · ')});
  const start=Date.parse(first.entryAt),end=last&&!lot.remaining?Date.parse(last.exitAt):Date.now();
  for(const alert of extra?.alerts||[]){
    const at=Date.parse(alert.lostAt||alert.confirmedAt);
    if(alert.symbol===first.symbol&&alert.day===marketDay(at)&&at>=start-1800000&&at<=end)
      timed.push({at,label:'Ticker alert · '+alert.direction+' · '+(alert.lostAt?'Setup lost':'Confirmed')});
  }
  let remaining=lot.total;
  if(!lot.events)for(const row of lot.exited){
    remaining-=row.quantity;
    timed.push({at:Date.parse(row.exitAt),label:(remaining?'Partial exit':'Final exit')+' · '+row.quantity+' × '+optionPremium(row.exitPrice)+' · '+remaining+' remaining'});
  }
  return <>
    <p>{first.symbol} · {first.expiration} · {first.strike} {first.optionType} · {first.position} · {zoneLabel}</p>
    {timed.sort((a,b)=>a.at-b.at).map((row,i)=><p key={i}>{journalStamp(row.at)} · {row.label}</p>)}
    {lot.rows.map(row=>{
      const note=records.entries.find(item=>item.key===reviewKey(row))?.value;
      const text=[row.notes,note?.emotion,note?.setup,note?.answer].filter(Boolean).join(' · ');
      return text&&<p key={row.id}>Journal · {text}</p>;
    })}
    {lot.exited.length>0&&<p>Realized gross {money(lot.gross)} · Fees {money(lot.fees)} · Net {money(lot.net)}</p>}
    <small>{extra&&!extra.alerts?'Alerts unavailable. ':''}Recent ticker alerts are context from 30 minutes before entry through the last exit or now. Matching plans and contract notes refer to the last closed Flex leg when available and do not prove intent. {lot.events?'Positions group overlapping holds in the same account, direction and contract. Equal-time entries are shown before exits. Independent strategies may overlap.':'Only rows with the same opening execution ID are combined.'}</small>
  </>;
}

export function Lifecycle({group,month,records,verified}){
  const [selected,pick]=useState(0),[open,expand]=useState(false);
  const [positions,grouped]=useState(true);
  const lots=useMemo(()=>(positions?positionRuns:openingLots)(group.trades)
    .filter(lot=>lot.rows.some(t=>inMonth(t,month)||journalDay(t.entryAt).startsWith(month))),[group,month,positions]);
  const {journalStamp}=useDisplayTime();
  const lot=lots[selected]||lots[0];
  if(!lot)return null;
  return <details onToggle={e=>expand(e.currentTarget.open)}>
    <summary>Trade lifecycle · {lots.length} {positions?'positions':'opening lots'}</summary>
    <label><input type="checkbox" checked={positions} onChange={e=>{grouped(e.target.checked);pick(0);}}/> Group overlapping lots</label>
    <small>Includes the full history of positions with an entry or exit this month. Realized amounts include all displayed closes.</small>
    <label>Opening execution <select value={selected} onChange={e=>pick(+e.target.value)}>
      {lots.map(({rows:[t]},i)=><option key={t.id} value={i}>{journalStamp(t.entryAt)} · {t.symbol} {t.strike} {t.optionType} · {i+1}</option>)}
    </select></label>
    {open&&<Timeline key={String(positions)+lot.rows[0].id} lot={lot} records={records} verified={verified}/>}
  </details>;
}
