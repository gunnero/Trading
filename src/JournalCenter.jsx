import {useEffect,useMemo,useState} from 'react';
import {Modal} from './DeskModal';
import {Attachments,useRecords} from './PrivateRecords';
import {reviewKey,accountReview,unifiedJournal} from './data/review-stats.mjs';
import {journalDay,money,tradeResult} from './data/journal.mjs';
import {csvText,excelXml} from './data/statement.mjs';
import {saveReport,printReport} from './DeskLibrary';
import {ibkrRequest} from './IbkrConnection';
import {useOptions} from './useOptionChain';
import {marketDay} from './data/calendar.mjs';
import {StrategyTest} from './StrategyTest';

export function ExtraReview({trade}){
  const records=useRecords(),key=reviewKey(trade);
  const [draft,edit]=useState(),[saved,done]=useState(false);
  const values=draft||records.entries.find(r=>r.key===key)?.value||{};
  function field(k,label,type='text'){
    return <label>{label}<input type={type} maxLength={200} min="0" max="100" value={values[k]||''} disabled={records.busy}
      onChange={e=>{done(false);edit({...values,[k]:e.target.value});}}/></label>;
  }
  return <details className="record-panel"><summary>Process review and attachments</summary>
    <div className="record-line">{field('emotion','Recorded emotion')}{field('setup','Setup category')}{field('grade','Rule adherence (0–100)','number')}
      {field('question','Personal review question')}{field('answer','Answer')}{field('tags','Custom tags')}</div>
    <button type="button" className="button secondary" disabled={!draft||records.busy}
      onClick={async()=>{if(draft.grade&&(!Number.isFinite(+draft.grade)||+draft.grade<0||+draft.grade>100))return;
        if(await records.change(key,draft))done(true);}}>Save process review</button>
    {saved&&<small role="status">Review saved</small>}
    <Attachments records={records} scope={key}/>
    {records.error&&<p role="alert">{records.error}</p>}
  </details>;
}

function EntryNote({records,id,initial,title}){
  const [draft,edit]=useState(null),[saved,done]=useState(false);
  const value=draft??records.entries.find(r=>r.key===id)?.value.text??initial;
  return <details>
    <summary>{title}</summary>
    <textarea aria-label={title} rows={5} value={value} maxLength={5000} onChange={e=>{edit(e.target.value);done(false);}}/>
    <div className="record-line"><button className="button secondary" disabled={records.busy} onClick={async()=>{
      if(await records.change(id,value.trim()?{text:value}:null)){done(true);edit(null);}
    }}>Save note</button>
    {saved&&<small>Saved</small>}
    <button className="text-button" onClick={()=>printReport(title,value)}>Print / PDF</button></div>
    <Attachments records={records} scope={id}/>
  </details>;
}

const columns=['Firm','Account','Ticker','Expiration','Side','Strike','Position','Quantity','Entry UTC','Entry price','Exit UTC','Exit price','Fees USD','Gross USD','Net USD'];
function Statement({trades}){
  const [include,select]=useState(true);
  const rows=[columns,...trades.map(t=>{
    const {gross,net}=tradeResult(t);
    return [t.firm,t.account,t.symbol,t.expiration,t.optionType,t.strike,t.position,t.quantity,t.entryAt,t.entryPrice,t.exitAt,t.exitPrice,t.fees,gross,net];
  })].map(row=>include?row:row.slice(2));
  return <div className="record-line">
    <label><span><input type="checkbox" checked={include} onChange={e=>select(e.target.checked)}/> Include account</span></label>
    <button className="text-button" onClick={()=>saveReport(csvText(rows),'journal.csv','text/csv')}>CSV</button>
    <button className="text-button" onClick={()=>saveReport(excelXml(rows),'journal.xml','application/xml')}>Excel XML</button>
    <button className="text-button" onClick={()=>printReport('Journal',rows.map(row=>row.join(' | ')).join('\n\n'))}>Print / PDF</button>
  </div>;
}

function Account({group,records,month,spreads}){
  const {account,firm,label}=group;
  const included=t=>journalDay(t.exitAt||t.entryAt).startsWith(month);
  const trades=group.trades.filter(included),duplicates=group.duplicates.filter(included);
  const result=accountReview(trades,records.entries);
  const {stats,basis,expectancy,low,longest,unrecovered,reviewed,days,positive,grade}=result;
  const costs=new Map();
  for(const t of trades){
    const reading=spreads.get(t.id);
    if(!Number.isFinite(reading?.entryCost))continue;
    for(const side of ['entry','exit']){
      const cost=reading[side+'Cost'];
      if(!Number.isFinite(cost))continue;
      const key=t.symbol+' · '+new Date(t[side+'At']).toISOString().slice(11,13)+'h UTC · '+side;
      const group=costs.get(key)||{count:0,sum:0};group.count++;group.sum+=cost;costs.set(key,group);
    }
  }
  const summary=[firm+' · '+label+' · '+month,stats.closed+' closed · '+money(stats[basis])+' '+basis,
    'Expectancy per closed record '+money(expectancy)+' · Max drawdown '+money(low),
    'Positive exit days '+positive+' / '+days+' · Reviewed '+reviewed+' / '+stats.closed,
    'What worked?','What will I change?'].join('\n');
  return <article>
    <strong>{firm} · {label}</strong>
    <div className="record-line"><span>Gross {money(stats.gross)}</span><span>Net {money(stats.net)}</span>
      <span>{stats.closed} closed · {stats.open} open</span><span>{positive}/{days} positive days</span></div>
    <p>{basis} · Expectancy {money(expectancy)} · Max drawdown {money(low)} · Longest completed recovery {(longest/3600000).toFixed(1)}h {unrecovered&&' · Still below peak'}</p>
    <p>{reviewed}/{stats.closed} reviewed · Mean personal adherence {grade==null?'—':grade.toFixed(1)+'%'} {reviewed>0&&reviewed===stats.closed&&' · All closed records reviewed'}</p>
    {result.groups.map(g=><p key={g.name}>{g.name} · {g.count} closed · Mean {money(g.sum/g.count)}</p>)}
    <details><summary>Reconcile · {duplicates.length} possible duplicates excluded · {stats.missingFees} fees missing · {stats.open} without exits</summary>
      {duplicates.map((t,i)=><p key={i}>Repeated ID or execution · {t.symbol} · {t.entryAt}</p>)}
      {trades.filter(t=>!t.exitAt||t.fees===null).map(t=><p key={t.id}>{t.symbol} · {t.entryAt} · {!t.exitAt?'No exit recorded':'Fees missing'}</p>)}
      <small>Open positions may be intentional. Check source reports for executions missing from the journal.</small>
    </details>
    {costs.size>0&&<details><summary>IBKR fill cost vs midpoint</summary>
      {[...costs].map(([key,g])=><p key={key}>{key} · {g.count} observations · {money(g.sum)}</p>)}
      <small>Positive is worse. Available pre-fill observations from the most recent 200 eligible closed trades within seven days.</small>
    </details>}
    <EntryNote records={records} id={'month-'+month+account} title="Monthly review" initial={summary}/>
    {!!trades.length&&<Statement trades={trades}/>}
  </article>;
}
function Center({workspace,close}){
  const records=useRecords(),[remote,set]=useState(),[month,select]=useState(()=>journalDay(Date.now()).slice(0,7));
  const costs=useOptions('strategy-spreads?day='+marketDay(Date.now()),0,60000);
  const spreads=new Map(costs.spreads?.map(r=>[r.id,r]));
  useEffect(()=>{
    let live=true;
    ibkrRequest('/api/journal/ibkr').then(value=>{if(live)set(value.journal.trades);}).catch(()=>{if(live)set(false);});
    return ()=>{live=false;};
  },[]);
  const groups=useMemo(()=>unifiedJournal(workspace.data.journal?.trades||[],remote||[]),[workspace,remote]);
  return <Modal wide title="Journal center" subtitle="USD options by account · Skopje exit month or entry month for open records" onClose={close}>
    <div className="trade-overview record-panel">
      <div className="record-line"><label>Report month<input type="month" value={month} onChange={e=>{if(e.target.value)select(e.target.value);}}/></label>
        <small>{remote===false?'Flex unavailable · local records only':remote?'Includes saved Flex records':'Loading Flex records…'}</small>
      </div>
      {records.error&&<p role="alert">{records.error}</p>}
      <EntryNote key={month} id={'skipped-'+month} records={records} title="Skipped setups · excluded from results" initial=""/>
      <StrategyTest workspace={workspace.data}/>
      {!groups.length&&remote!==undefined&&<p>No option trades recorded.</p>}
      {groups.map(group=><Account key={month+group.account} {...{group,month,records,spreads}}/>)}
      <small>Outcomes use net when fees are complete. Streaks use earlier exit times in the selected month. Recovery runs from the first negative drawdown observation to the next peak.</small>
    </div>
  </Modal>;
}
export function JournalCenter({workspace}){
  const [visible,show]=useState(false);
  return <><button className="button secondary" onClick={()=>show(true)}>Journal center</button>
    {visible&&<Center workspace={workspace} close={()=>show(false)}/>}</>;
}
