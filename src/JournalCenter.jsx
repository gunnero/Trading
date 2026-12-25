import {useEffect,useMemo,useState} from 'react';
import {Modal} from './DeskModal';
import {Attachments,useRecords,RecordStatus} from './PrivateRecords';
import {reviewKey,accountReview,unifiedJournal} from './data/review-stats.mjs';
import {journalDay,money} from './data/journal.mjs';
import {apiFetch} from './auth-client';
import {AdditionalFields,Documents,Lifecycle,OtherSources,ProcessSummary,ResolveRecords,Statement} from './JournalInsights';
import {PortfolioPrivacyControls,usePortfolioPrivacy} from './PortfolioPrivacy';
import {questions} from './data/journal-insights.mjs';
import {printReport} from './DeskLibrary';
import {ibkrRequest} from './IbkrConnection';
import {useOptions} from './useOptionChain';
import {marketDay} from './data/calendar.mjs';
import {StatementCheck} from './StatementCheck';
import {StrategyTest} from './StrategyTest';

export function ExtraReview({trade}){
  const records=useRecords(),key=reviewKey(trade);
  const [draft,edit]=useState(),[saved,done]=useState(false);
  const values=draft||records.entries.find(r=>r.key===key)?.value||{};
  const invalidGrade=values.grade&&(!Number.isFinite(+values.grade)||+values.grade<0||+values.grade>100);
  function field(k,label,type='text'){
    return <label>{label}<input type={type} maxLength={200} min="0" max="100" value={values[k]||''} disabled={records.busy}
      onChange={e=>{done(false);edit({...values,[k]:e.target.value});}}/></label>;
  }
  return <details className="record-panel"><summary>Process review and attachments</summary>
    <div className="record-line">{field('emotion','Recorded emotion')}{field('setup','Setup category')}{field('grade','Rule adherence (0–100)','number')}
      {field('question','Personal review question')}{field('answer','Answer')}{field('tags','Custom tags')}</div>
    {records.ready&&<AdditionalFields records={records} values={values} change={next=>{done(false);edit(next);}}/>}
    {invalidGrade&&<small role="alert">Rule adherence must be between 0 and 100.</small>}
    {questions(values.extra).some(row=>row.label==='New field')&&<small>Give each field a name before saving.</small>}
    <button type="button" className="button secondary" disabled={!draft||records.busy||!!invalidGrade||questions(values.extra).some(row=>row.label==='New field')}
      onClick={async()=>{
        const cleaned=Object.fromEntries(Object.entries(draft).filter(([k,v])=>v.trim()&&!(k==='extra'&&!questions(v).length)));
        if(await records.change(key,Object.keys(cleaned).length?cleaned:null)){done(true);edit(null);}}}>Save process review</button>
    {saved&&<small role="status">Review saved</small>}
    <Attachments records={records} scope={key}/>
    <RecordStatus records={records} label="journal reviews"/>
  </details>;
}

function EntryNote({records,id,initial,title}){
  const [draft,edit]=useState(null),[saved,done]=useState(false);
  const value=draft??records.entries.find(r=>r.key===id)?.value.text??initial;
  return <details>
    <summary>{title}</summary>
    <textarea disabled={records.busy} aria-label={title} rows={5} value={records.ready?value:''} maxLength={5000} onChange={e=>{edit(e.target.value);done(false);}}/>
    <div className="record-line"><button className="button secondary" disabled={records.busy} onClick={async()=>{
      if(await records.change(id,value.trim()?{text:value}:null)){done(true);edit(null);}
    }}>Save note</button>
    {saved&&<small>Saved</small>}
    <button className="text-button" disabled={!records.ready} onClick={()=>printReport(title,value)}>Print / PDF</button></div>
    <Attachments records={records} scope={id}/>
  </details>;
}

function Account({group,records,month,spreads,verified}){
  const {account,firm,label}=group;
  const included=t=>journalDay(t.exitAt||t.entryAt).startsWith(month);
  const trades=group.trades.filter(included),duplicates=group.duplicates.filter(included);
  const result=accountReview(trades,records.entries);
  const {stats,basis,expectancy,low,longest,unrecovered,reviewed,days,positive,grade}=result;
  const costs=new Map();
  for(const t of trades){
    const reading=verified.has(t)&&spreads.get(t.id);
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
    <ResolveRecords trades={trades} duplicates={duplicates}/>
    <Lifecycle {...{group,month,records,verified}}/>
    <ProcessSummary {...{trades,records,basis}}/>
    {costs.size>0&&<details><summary>IBKR fill cost vs midpoint</summary>
      {[...costs].map(([key,g])=><p key={key}>{key} · {g.count} observations · {money(g.sum)}</p>)}
      <small>Positive is worse. Available pre-fill observations from the most recent 200 eligible closed trades within seven days.</small>
    </details>}
    <EntryNote records={records} id={'month-'+month+account} title="Monthly review" initial={summary}/>
    {!!trades.length&&<Statement {...{trades,records,month}}/>}
  </article>;
}
function Center({workspace,close}){
  const records=useRecords(),[remote,set]=useState(),[month,select]=useState(()=>journalDay(Date.now()).slice(0,7));
  const [cfd,setCFD]=useState();
  const privacy=usePortfolioPrivacy();
  const costs=useOptions('strategy-spreads?day='+marketDay(Date.now()),0,60000);
  const spreads=new Map(costs.spreads?.map(r=>[r.id,r]));
  useEffect(()=>{
    let live=true;
    const life=new AbortController();
    apiFetch('/api/journal/trading212-cfd?view=performance&journal=1',{signal:AbortSignal.any([life.signal,AbortSignal.timeout(12000)])})
      .then(reply=>{if(!reply.ok)throw Error();return reply.json();})
      .then(data=>{if(live)setCFD(data);}).catch(()=>{if(live)setCFD(false);});
    ibkrRequest('/api/journal/ibkr').then(value=>{if(live)set(value);}).catch(()=>{if(live)set(false);});
    return ()=>{live=false;life.abort();};
  },[]);
  const verified=useMemo(()=>new Set(remote?.journal?.trades||[]),[remote]);
  const groups=useMemo(()=>unifiedJournal(workspace.data.journal?.trades||[],remote?.journal?.trades||[]),[workspace,remote]);
  return <Modal wide title="Journal center" subtitle="USD options by account and CFD statements by currency · Skopje exit month or entry month for open records" onClose={close}>
    <div className="trade-overview record-panel">
      <div className="record-line"><label>Report month<input type="month" value={month} onChange={e=>{if(e.target.value)select(e.target.value);}}/></label>
        <small>{remote===false?'Flex unavailable · local records only':remote?'Includes saved Flex records':'Loading Flex records…'}</small>
      </div>
      <PortfolioPrivacyControls/>
      {privacy.privateMode?<p>Journal details and exports hidden. Show names and balances to review records.</p>:<>
      <RecordStatus records={records} label="journal reviews"/>
      <EntryNote key={month} id={'skipped-'+month} records={records} title="Skipped setups · excluded from results" initial=""/>
      <Documents key={'documents-'+month} {...{records,month,groups}}/>
      <StrategyTest workspace={workspace.data} records={records} groups={groups} verified={verified}/>
      <StatementCheck key={'statement-'+month} groups={groups} month={month} flex={remote}/>
      <OtherSources key={'cfd-'+month} records={records} month={month} flex={remote} cfd={cfd}/>
      {!groups.length&&remote!==undefined&&<p>No option trades recorded.</p>}
      {groups.map(group=><Account key={month+group.account} {...{group,month,records,spreads,verified}}/>)}
      <small>Outcomes use net when fees are complete. Streaks use earlier exit times in the selected month. Recovery runs from the first negative drawdown observation to the next peak.</small></>}
    </div>
  </Modal>;
}
export function JournalCenter({workspace}){
  const [visible,show]=useState(false);
  return <><button className="button secondary" onClick={()=>show(true)}>Journal center</button>
    {visible&&<Center workspace={workspace} close={()=>show(false)}/>}</>;
}
