import {usePortfolioPrivacy} from './PortfolioPrivacy';
import {categories} from './settings-navigation';
import {useRecent} from './RecentDestinations';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Modal} from './DeskModal';
import {apiFetch} from './auth-client';
import {readView} from './useDeskView';
import {useDisplayTime} from './DisplayTime';
import {journalBroker} from './data/journal-brokers.mjs';
import {journalTabs} from './data/journal-navigation.mjs';
import {CONTEXT_INSTRUMENTS,CONTEXT_TITLES} from './data/market-context.mjs';
import {marketTabs,portfolioTabs} from './data/navigation.mjs';
import {optionListings} from './data/option-listings.mjs';
import {contractLabel,chainClock} from './data/option-chain.mjs';
import {validDay} from './data/calendar.mjs';
import './command-palette.css';

export function usePaletteKey(open){
  useEffect(()=>{
    function handle(e){
      if(e.defaultPrevented||e.isComposing||e.repeat||!(e.metaKey||e.ctrlKey)||e.key.toLowerCase()!=='k'||e.altKey||e.shiftKey||
        document.querySelector('dialog[open],[aria-modal=true]')||e.target.isContentEditable||
        e.target.closest?.('input,textarea,select,[role=textbox]'))return;
      e.preventDefault();open('commands');
    }
    window.addEventListener('keydown',handle);
    return ()=>window.removeEventListener('keydown',handle);
  },[open]);
}

function useRecords(url){
  const [data,set]=useState(null);
  useEffect(()=>{
    if(!url)return;
    const life=new AbortController();
    async function read(){
      try{
        const r=await apiFetch(url,{signal:AbortSignal.any([life.signal,AbortSignal.timeout(10000)])});
        if(!r.ok)throw Error();
        const body=await r.json();
        if(!life.signal.aborted)set(body);
      }catch{if(!life.signal.aborted)set(false);}
    }
    void read();
    return ()=>life.abort();
  },[url]);
  return data;
}

export function CommandPalette({news,sections,watchlist,trades,chain,onChoose,onClose}){
  const [query,search]=useState(''),[cursor,move]=useState(null),[limit,expand]=useState(50);
  const history=useRecent();
  const [recent,reset]=useState(()=>history.rows);
  const [current]=useState(()=>chain.current?.contracts||[]);
  const [pins]=useState(()=>readView('trading-desk.pins.v1'));
  const {journalStamp,zoneLabel}=useDisplayTime();
  const broker=useRecords('/api/journal/ibkr'),paper=useRecords('/api/options/paper');
  const {privateMode}=usePortfolioPrivacy();
  const [preview,show]=useState(null),[extended,enable]=useState(false);
  const lessons=useRecords(extended?'/api/desk/lessons':null);
  const portfolio=useRecords(extended&&!privateMode?'/api/portfolio':null);
  const list=useRef(null),input=useRef(null),back=useRef(null);
  function choose(item){
    if(item.preview)show(item);
    else onChoose(item);
  }
  useEffect(()=>{(preview?back:input).current?.focus();},[preview]);
  const entries=useMemo(()=>{
    const items=[];
    function add(kind,title,detail,action,extra=''){
      const id=kind+'-'+(action.key||action.route||action.dialog||action.macro||action.entry?.id||action.contract?.selected);
      items.push({kind,title,detail,...action,id,search:[kind,title,detail,extra].join(' ').toLowerCase()});
    }
    for(const {title,id} of sections)add('Page',title,'',{route:id},id==='portfolio'?'accounts':'');
    add('Page','Portfolio reports','',{route:'portfolio/insights/reports'});
    for(const {title,route} of [...marketTabs,...portfolioTabs]){
      if(!sections.some(item=>item.id===route))add('Page',title,'',{route});
    }
    for(const {label,id} of journalTabs)if(id!=='other'||trades?.some(t=>journalBroker(t)==='other'))add('Page','Journal · '+label,'',{route:'journal/'+id});
    add('Page','Key levels','',{route:'levels'});
    const tags={account:'password login',connections:'IBKR Yahoo feeds providers',charts:'interval indicators drawing defaults',
      workspace:'appearance diagnostics menu order keyboard shortcuts backups',transfers:'expenses payments',watchlist:'symbols import'};
    for(const {id,label} of categories)add('Settings',label,'',{route:'settings/'+id},tags[id]);
    for(const [title,dialog] of [['Day recap','day-recap'],['Daily risk','day-risk'],['Session hours','market-hours']])add('Tool',title,'',{dialog});
    const listings=optionListings(watchlist);
    const watched=new Map(watchlist.map(entry=>[entry.id,entry]));
    for(const [key,entry] of listings){
      add('Chart',entry.symbol,entry.exchange,{entry},
        watched.has(entry.id)?['watchlist',watched.get(entry.id).name,entry.group].join(' '):'');
      watched.delete(entry.id);
      add('Chain',entry.symbol+' options',entry.exchange,{route:'options/'+key});
    }
    for(const [macro,label] of CONTEXT_INSTRUMENTS)add('Chart',label,CONTEXT_TITLES[macro],{macro});
    const seen=new Set(),dates=new Map();
    for(const [source,rows] of [['In window',current],['Pinned',pins],['Saved',paper?.picks],['Recent',recent.map(item=>item.contract)]]){
      if(!Array.isArray(rows))continue;
      for(const c of rows){
        if(!c||typeof c.key!=='string'||seen.has(c.key)||!validDay(c.expiry)||!Number.isFinite(c.strike)||
          c.strike<=0||c.strike>=100000||c.key.length>128||!['C','P'].includes(c.right)||typeof c.symbol!=='string')continue;
        const key=c.marketKey||c.listing||c.symbol;
        if(listings.get(key)?.symbol!==c.symbol)continue;
        if(!dates.has(key))dates.set(key,chainClock(Date.now(),c.symbol).first);
        if(c.expiry<dates.get(key))continue;
        seen.add(c.key);
        add('Contract',contractLabel(c),c.expiry+' · '+source,{contract:{marketKey:key,expiry:c.expiry,center:c.strike,selected:c.key}});
      }
    }
    const journal=[...(trades||[]),...(broker?.journal?.trades||[])].sort((a,b)=>Date.parse(b.entryAt)-Date.parse(a.entryAt));
    for(const t of journal){
      if(!t.id||!t.firm||!t.entryAt)continue;
      const tab=journalBroker(t);
      add('Replay',t.symbol+' '+t.strike+' '+(t.optionType==='CALL'?'Call':'Put'),
        t.firm+' · '+journalStamp(t.entryAt)+' '+zoneLabel,{route:'journal/'+tab+'/'+encodeURIComponent(t.id)},
        ['journal',t.expiration,...(t.tags||[])].join(' '));
    }
    for(const entry of watched.values())add('Watchlist',entry.symbol,[entry.exchange,entry.group].join(' · '),{entry},entry.name);
    for(const article of news?.data?.articles||[]){
      if(!article.title||!/^https:\/\//i.test(article.url))continue;
      const stamp=Number.isFinite(Date.parse(article.publishedAt))?journalStamp(article.publishedAt)+' '+zoneLabel:'';
      add('News',article.title,[article.publisher,stamp].filter(Boolean).join(' · '),{key:article.id||article.url,preview:article});
    }
    for(const lesson of lessons?.lessons||[])add('Lesson',lesson.title,'Ask DESK playbook',
      {key:lesson.id,preview:lesson},[lesson.rules,lesson.levelMethod,lesson.evidence].join(' '));
    if(!privateMode)for(const account of portfolio?.data?.accounts||[]){
      for(const h of account.snapshot?.holdings||[])add('Holding',h.ticker,[h.name,account.label].filter(Boolean).join(' · '),
        {key:account.id+'/'+h.ticker,route:'portfolio/account/'+encodeURIComponent(account.id)},'portfolio');
    }
    return items;
  },[sections,watchlist,trades,current,pins,broker,paper,recent,journalStamp,zoneLabel,news,lessons,portfolio,privateMode]);
  const words=query.trim().toLowerCase().split(/\s+/);
  const previous=query.trim()?[]:recent.map(({id})=>entries.find(item=>item.id===id)).filter(Boolean).slice(0,6);
  const filtered=[...previous,...entries.filter(item=>!previous.includes(item)&&words.every(w=>item.search.includes(w)))];
  const selected=filtered.findIndex(item=>item.id===cursor);
  const index=selected<0?0:selected;
  const count=Math.max(index+1,limit);
  useEffect(()=>{list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});},[index,query]);
  function keyDown(e){
    if(e.nativeEvent.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();onClose();return;}
    if(!filtered.length)return;
    const delta=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0;
    if(delta){e.preventDefault();move(filtered[(index+delta+filtered.length)%filtered.length].id);}
    if(e.key==='Enter'){e.preventDefault();choose(filtered[index]);}
  }
  return <Modal title="Search Trading Desk" onClose={onClose} initialFocus="input" className="desk-search">
    {preview?<article className="desk-search-body">
      <button ref={back} type="button" className="text-button" onClick={()=>show(null)}>← Back to search</button>
      <h3>{preview.title}</h3><small>{preview.detail}</small>
      {preview.kind==='News'?<a href={preview.preview.url} target="_blank" rel="noopener noreferrer">Read at publisher ↗</a>:
        [preview.preview.rules,preview.preview.levelMethod,preview.preview.evidence].filter(Boolean)
          .map((value,i)=><p key={i} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{value}</p>)}
    </article>:<div className="desk-search-body">
      <input ref={input} type="search" role="combobox" aria-label="Search the desk" aria-expanded="true" aria-controls="desk-results"
        aria-autocomplete="list" aria-activedescendant={filtered.length?'desk-result-'+index:undefined}
        placeholder="Symbol, strike, page, journal tag…" autoComplete="off" value={query}
        onChange={e=>{if(e.target.value.trim().length>=2)enable(true);search(e.target.value);move(null);expand(50);}} onKeyDown={keyDown}/>
      <small>{filtered.length} results · ↑ ↓ to move · Enter to open · Esc to close</small>
      {!!previous.length&&<small>Recent in this tab · <button type="button" className="text-button"
        onClick={()=>{history.clear();reset([]);move(null);}}>Clear recent destinations</button></small>}
      <div id="desk-results" role="listbox" aria-label="Desk results" ref={list}>
        {filtered.slice(0,count).map((item,i)=><button key={item.id} type="button" id={'desk-result-'+i}
          role="option" tabIndex={-1} aria-selected={i===index} onClick={()=>choose(item)}>
          <span><strong>{item.title}</strong>{item.detail&&<small>{item.detail}</small>}</span><b>{i<previous.length?'Recent · ':''}{item.kind}</b>
        </button>)}
      </div>
      {count<filtered.length&&<button className="text-button" onClick={()=>expand(count+50)}>Show more results</button>}
      {!filtered.length&&<p>No matches. Try a symbol or a page name.</p>}
      <small>Current, pinned and saved contracts · Options journal entries
        {(paper===null||broker===null)&&' · Loading…'}{broker===false&&' · IBKR journal unavailable'}{paper===false&&' · Saved picks unavailable'}
        {extended&&lessons===false&&' · Lessons unavailable'}
        {privateMode?' · Holdings hidden':extended&&portfolio===false&&' · Holdings unavailable'}
        {extended&&(lessons===null||!privateMode&&portfolio===null)&&' · Searching saved records…'}</small>
    </div>}
  </Modal>;
}
