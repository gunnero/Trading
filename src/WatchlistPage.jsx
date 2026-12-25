import {useState} from 'react';
import {useRecords,RecordStatus} from './PrivateRecords';
import {PageHeader} from './PageHeader';
import {Modal} from './DeskModal';
import {Sparkline} from './Sparkline';
import {useMarketChart} from './useMarketData';
import {useDisplayTime} from './DisplayTime';
import {quotePrice,quoteSourceLabel,quoteTone,quoteDelay,quoteKey} from './data/quotes.mjs';
import {stageLabel} from './data/retests.mjs';
import {boardRow,defaultFilter,matchesBoard,sortBoard,parseBoardImport,heatGroups,membershipChanges} from './data/watch-boards.mjs';
import {saveReport} from './DeskLibrary';
import './watch-boards.css';

const pct=n=>Number.isFinite(n)?n.toFixed(2)+'%':'—';
function saved(value){
  try{
    const ids=JSON.parse(value.ids||'[]'),rules=JSON.parse(value.rules||'null');
    return {name:value.name,captured:value.captured==='true',ids:Array.isArray(ids)?ids:[],rules:rules&&typeof rules==='object'?rules:null};
  }catch{return {ids:[]};}
}
function Trend({r,period}){
  const chart=useMarketChart(quoteKey(r.entry),'D',period==='daily',900000);
  const data=period==='daily'?chart.candles?.slice(-20).map(c=>c.ohlc[1]):r.quote?.trend;
  return data?.length>1?<div className="watch-trend"><Sparkline data={data} tone={data.at(-1)>=data[0]?'green':'red'}/>
    {period==='daily'&&<small>{chart.quote?.provider||'Daily'} · {chart.status}</small>}</div>:'—';
}
function Notes({id,records,close}){
  const key='note-'+id;
  const [draft,edit]=useState(records.entries.find(r=>r.key===key)?.value||{date:'',text:''});
  return <Modal title={id+' research'} onClose={close}>
    <form className="record-panel market-panel" onSubmit={async e=>{
      e.preventDefault();if(await records.change(key,draft.text||draft.date?draft:null))close();
    }}>
      <label>Important date <input type="date" value={draft.date||''} disabled={records.busy} onChange={e=>edit({...draft,date:e.target.value})}/></label>
      <textarea rows={7} aria-label="Research notes" value={draft.text||''} disabled={records.busy} onChange={e=>edit({...draft,text:e.target.value})} maxLength={5000}/>
      <button className="button primary" disabled={records.busy}>Save research</button>
      {records.error&&<p role="alert">{records.error}</p>}
    </form>
  </Modal>;
}
export default function WatchlistPage({watchlist,sheet,quotes,scan,onInspect,manage}){
  const [groupBy,group]=useState('sector');
  const records=useRecords('/api/watchlist/boards');
  const [filter,change]=useState(defaultFilter),[order,sort]=useState(''),[selected,choose]=useState([]);
  const [list,set]=useState(''),[layout,view]=useState('Table'),[period,frame]=useState('session');
  const [note,edit]=useState(null),[name,rename]=useState(''),[count,more]=useState(12),[error,report]=useState('');
  const {clockStamp,quoteStamp}=useDisplayTime();
  const lists=records.entries.filter(e=>e.key.startsWith('list-')).map(({key,value})=>({key,...saved(value)}));
  const active=lists.find(row=>row.key===list);
  const all=watchlist.map(e=>boardRow(e,sheet,quotes,scan));
  const rows=!active?all:active.rules?all.filter(r=>matchesBoard(r,active.rules)):active.ids.map(id=>all.find(r=>r.id===id)).filter(Boolean);
  const shown=sortBoard((layout==='Compare'?all.filter(r=>selected.includes(r.id)):rows.filter(r=>matchesBoard(r,filter))),order);
  const visible=shown.slice(0,period==='daily'?Math.min(8,count):count);
  function switchList(key){set(key);view('Table');change(defaultFilter);sort('');more(12);report('');}
  async function create(dynamic){
    const title=name.trim();
    if(!title||lists.some(r=>r.name.toLowerCase()===title.toLowerCase())){report('Choose a unique list name.');return;}
    const key='list-'+crypto.randomUUID();
    if(await records.change(key,{name:title,ids:JSON.stringify(dynamic?all.filter(r=>matchesBoard(r,filter)).map(r=>r.id):selected),captured:'true',rules:JSON.stringify(dynamic?filter:null)})){
      switchList(key);rename('');
    }
  }
  function members(ids){
    if(!active||active.rules)return;
    return records.change(list,{name:active.name,ids:JSON.stringify([...new Set(ids)])});
  }
  function update(key,value){change({...filter,[key]:value});more(12);}
  return <div className="watch-boards record-panel">
    <PageHeader title="Watchlist" description="Monitor saved listings and compare your own groups."
      actions={<button className="button secondary" onClick={manage}>Manage symbols</button>}/>
    <div className="record-line">
      <select aria-label="Named watchlist" disabled={records.busy} value={list} onChange={e=>switchList(e.target.value)}>
        <option value="">All listings ({all.length})</option>
        {lists.map(l=><option key={l.key} value={l.key}>{l.name}{l.rules?' · Dynamic':''}</option>)}
      </select>
      {['Table','Heatmap','Compare'].map(v=><button key={v} className="button secondary" disabled={v==='Compare'&&!selected.length}
        aria-pressed={layout===v} onClick={()=>view(v)}>{v}</button>)}
      <select aria-label="Mini chart period" value={period} onChange={e=>frame(e.target.value)}>
        <option value="session">Session</option><option value="daily">20 daily bars · first 8</option>
      </select>
      <select aria-label="Sort listings" value={order} onChange={e=>sort(e.target.value)}>
        {Object.entries({'':'List order',id:'Listing',price:'Price ↓',move:'Change ↓',volume:'Volume ↓',distance:'Nearest level',sector:'Sector',group:'Asset',setup:'Setup'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
    </div>
    {layout!=='Compare'&&<details><summary>Filters and dynamic lists · {shown.length} matches</summary>
      {active?.rules&&<p>Saved conditions · {Object.entries(active.rules).filter(([,v])=>v).map(([k,v])=>k+' '+v).join(' · ')||'All listings'}</p>}
      <div className="record-line">
        <input aria-label="Listing search" type="search" value={filter.text} placeholder="Symbol or name" maxLength={60} onChange={e=>update('text',e.target.value)}/>
        {['group','sector','setup'].map(k=><select key={k} value={filter[k]} aria-label={'Filter '+k} onChange={e=>update(k,e.target.value)}>
          <option value="">Any {k}</option>
          {[...new Set([...all.map(r=>r[k]),filter[k]])].filter(Boolean).sort().map(v=><option key={v} value={v}>{v}</option>)}
        </select>)}
        {[['move','Change ≥ %'],['price','Price ≥'],['volume','Volume ≥'],['distance','Zone distance ≤ %']].map(([k,label])=><label key={k}>{label}
          <input type="number" step="any" value={filter[k]} onChange={e=>update(k,e.target.value)}/></label>)}
        <button className="text-button" onClick={()=>change(defaultFilter)}>Clear filters</button>
      </div>
      <small>Dynamic conditions always run across the master list. Missing or cached quotes do not pass numeric filters. Sector labels use the desk’s mapped companies.</small>
    </details>}
    <div className="record-line">
      <span>{selected.length} selected</span>
      <button className="text-button" onClick={()=>choose(shown.map(r=>r.id))}>Select matches</button>
      <button className="text-button" onClick={()=>{choose([]);view('Table');}}>Clear selection</button>
      <button className="text-button" disabled={!selected.length} onClick={()=>saveReport(selected.join('\n'),'watchlist.txt','text/plain')}>Export selection</button>
      <label>Import selection<input type="file" accept=".txt,.csv" onChange={async e=>{
        const file=e.target.files[0];e.target.value='';
        if(!file)return;
        try{if(file.size>32000)throw Error('Choose a file up to 32 KB.');choose(parseBoardImport(await file.text(),watchlist));report('');}
        catch(err){report(err.message);}
      }}/></label>
    </div>
    <div className="record-line">
      <input aria-label="List name" placeholder="List name" value={name} onChange={e=>rename(e.target.value)} maxLength={60}/>
      <button className="button secondary" disabled={records.busy||!name.trim()} onClick={()=>create(false)}>Save selection</button>
      <button className="button secondary" disabled={records.busy||!name.trim()} onClick={()=>create(true)}>Save dynamic list</button>
      {active?.rules&&<button className="text-button" disabled={records.busy}
        onClick={()=>records.change(active.key,{name:active.name,ids:JSON.stringify(rows.map(r=>r.id)),captured:'true',rules:JSON.stringify(active.rules)})}>
        Record current matches</button>}
      {active&&!active.rules&&<>
        <button className="text-button" disabled={!selected.length||records.busy} onClick={()=>members([...active.ids,...selected])}>Add selected</button>
        <button className="text-button" disabled={!selected.length||records.busy} onClick={()=>members(active.ids.filter(id=>!selected.includes(id)))}>Remove selected</button>
        <button className="text-button" disabled={!selected.length||records.busy} onClick={()=>members([...selected.filter(id=>active.ids.includes(id)),...active.ids])}>Move to top</button>
      </>}
      {active&&<button className="text-button" disabled={records.busy} onClick={async()=>{if(confirm('Delete this named list? Master listings and saved notes stay available.')&&await records.change(active.key,null))switchList('');}}>Delete list</button>}
    </div>
    <RecordStatus records={records} label="lists and notes"/>
    {error&&<p role="alert">{error}</p>}
    {layout==='Heatmap'&&<>
      <label>Aggregate by <select value={groupBy} onChange={e=>group(e.target.value)}>
        <option value="sector">Sector</option><option value="group">Asset group</option></select></label>
      <div className="watch-heat">{heatGroups(shown,groupBy).map(g=>
        <div key={g.name} className={g.mean>0?'green':g.mean<0?'red':'muted'} style={{'--heat':Math.min(32,5+Math.abs(g.mean||0)*6)+'%'}}>
          <strong>{g.name} · {pct(g.mean)}</strong>
          <small>{g.up} up · {g.down} down · {g.covered}/{g.total} covered</small>
        </div>)}</div>
      <small>Equal-weight mean of available percentage changes across all matches. Excludes cached or missing readings. Session dates can differ.</small>
    </>}
    <div className={'board-grid layout-'+layout}>
      {visible.map(r=>{
        const research=records.entries.find(n=>n.key==='note-'+r.id)?.value;
        return <article key={r.id} data-tone={quoteTone(r.quote)} style={{'--move':Math.min(36,6+Math.abs(r.move||0)*5)+'%'}}>
          <div><label><input type="checkbox" aria-label={'Select '+r.id} checked={selected.includes(r.id)} onChange={e=>{
            const next=e.target.checked?[...selected,r.id]:selected.filter(id=>id!==r.id);
            choose(next);if(!next.length)view('Table');
          }}/></label> <button className="text-button" onClick={()=>onInspect(r.entry)}>{r.entry.symbol}</button>
          <small>{r.entry.exchange} · {r.group}</small></div>
          <div><strong>{quotePrice(r.quote)}</strong> <span className={quoteTone(r.quote)}>{pct(r.move)}</span>
            <small>{quoteSourceLabel(r.result)} · {r.result?.status==='stale'?'Cached':r.quote?quoteDelay(r.quote):r.result?.status}</small>
            {r.quote&&<small>{quoteStamp(r.quote)}</small>}</div>
          <Trend r={r} period={period}/>
          <div>{r.sector}<small>Vol {r.volume?.toLocaleString()??'—'}</small></div>
          <div>{r.setup==='unknown'?'No setup reading':stageLabel(r.setup)}<small>Zone distance {pct(r.distance)}</small></div>
          <div><button className="text-button" disabled={records.busy} onClick={()=>edit(r.id)}>{!records.ready?'Notes':research?'View notes':'Add notes'}</button><small>{research?.date}</small></div>
        </article>;
      })}
    </div>
    {visible.length<shown.length&&period!=='daily'&&<button className="button secondary" onClick={()=>more(count+24)}>Show more · {visible.length} of {shown.length}</button>}
    {!visible.length&&<p>No matching listings.</p>}
    <details><summary>Saved list history · last 150 edits</summary>
      <small>Dynamic membership is captured when saved or when you record matches. Earlier rule-only edits have no member snapshot.</small>
      {records.history.map((event,i)=>{
        const before=saved(event.before||{}),after=saved(event.after||{});
        const prior=before.rules&&!before.captured?null:before.ids;
        const next=after.rules&&!after.captured?null:after.ids;
        const diff=membershipChanges(prior,next);
        return <details key={i}>
          <summary>{clockStamp(event.at)} · {after.name||before.name} · {!event.after?'Deleted':after.rules?'Dynamic':'Named'} · {diff?'+'+diff.added.length+' / −'+diff.removed.length:'Members unavailable'}</summary>
          <p>Before · {prior?.join(', ')||(prior?'Empty':'Unavailable')}</p>
          <p>After · {next?.join(', ')||(next?'Empty':'Unavailable')}</p>
          {diff&&<small>Added · {diff.added.join(', ')||'None'} · Removed · {diff.removed.join(', ')||'None'}</small>}
        </details>;
      })}
    </details>
    {note&&<Notes records={records} id={note} close={()=>edit(null)}/>}
  </div>;
}
