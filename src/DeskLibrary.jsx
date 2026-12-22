import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {Modal} from './DeskModal';

function markdown(chat){
  const escape=s=>String(s||'').replace(/[\\`*_{}[\]()<>#|!~]/g,'\\$&');
  return ['# '+escape(chat.title),...chat.turns.flatMap(({question,data})=>[
    '## '+escape(question),data.generatedAt,escape(data.answer?.text)||'Source lookup',
    ...data.sources.flatMap(s=>['### '+escape(s.title)+' · '+escape(s.status),escape(s.source)+' '+(s.asOf||''),escape(s.message),
      ...s.rows.map(r=>'- '+escape(r.title)+' · '+escape(r.detail))])
  ])].join('\n\n');
}
export function saveReport(text,name,type='text/markdown'){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([text],{type:type+';charset=utf-8'}));
  link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
export function printReport(title,text){
  const win=window.open('','_blank');
  if(!win)return false;
  win.opener=null;
  win.document.title=title;
  const pre=win.document.createElement('pre');
  pre.style.cssText='font:14px/1.6 system-ui;white-space:pre-wrap;overflow-wrap:anywhere';
  pre.textContent=text;win.document.body.append(pre);
  win.focus();win.print();
  return true;
}

export function DeskLibrary({request,fill,chat,close,initial}){
  const [state,set]=useState(),[draft,edit]=useState(initial||null),[query,filter]=useState('');
  const [error,report]=useState(''),[busy,wait]=useState(false);
  const usage=state?.usage;
  useEffect(()=>{
    const life=new AbortController();
    request('library',null,life.signal).then(set).catch(e=>{if(!life.signal.aborted)report(e.message);});
    return ()=>life.abort();
  },[]);
  async function update(change){
    wait(true);report('');
    try{
      set(await request('library',{...change,revision:state.revision}));
      if(change.kind!=='budget')edit(null);
    }catch(e){report(e.message);}finally{wait(false);}
  }
  return createPortal(<Modal title="Ask DESK library" subtitle="Saved privately. Only prompts you insert and send enter the conversation." onClose={()=>{if(!busy)close();}}>
    <section className="desk-library">
      {error&&<p role="alert">{error}</p>}
      {state&&<>
        {chat&&<div className="at-actions">
          <button className="button secondary" onClick={()=>saveReport(markdown(chat),'desk-chat.md')}>Export Markdown</button>
          <button className="button secondary" onClick={()=>{if(!printReport(chat.title,markdown(chat)))report('Allow the print window to export a PDF.');}}>Print or save PDF</button>
        </div>}
        {usage&&<details><summary>AI usage · ${usage.estimated.toFixed(4)} of ${usage.limit.toFixed(2)}</summary>
          <p>{usage.month} UTC · {usage.requests} upstream attempts counted since tracking began this month. Estimates include reservations and may differ from invoices.</p>
          <form onSubmit={e=>{e.preventDefault();update({kind:'budget',limit:+e.target.elements.cap.value});}}>
            <label>Monthly reservation limit in USD <input type="number" required name="cap" step=".01" min="0" max="20" defaultValue={usage.limit}/></label>
            <button className="button secondary" disabled={busy}>Save limit</button>
          </form>
        </details>}
        {draft?<form onSubmit={e=>{e.preventDefault();update(draft);}}>
          <label>Category <select value={draft.kind} onChange={e=>edit({...draft,kind:e.target.value})}>
            {['Prompt','Conclusion','Term','Preference','Rule'].map(kind=><option key={kind}>{kind}</option>)}</select></label>
          <input required aria-label="Entry title" placeholder="Title" maxLength={100} value={draft.title} onChange={e=>edit({...draft,title:e.target.value})}/>
          <textarea required aria-label="Entry text" rows={6} maxLength={draft.kind==='Prompt'?600:6000} value={draft.text} onChange={e=>edit({...draft,text:e.target.value})}/>
          <div className="at-actions">
            <button className="button primary" disabled={busy}>Save entry</button>
            <button type="button" className="text-button" disabled={busy} onClick={()=>edit(null)}>Cancel</button>
          </div>
        </form>:<>
          <input type="search" aria-label="Search library" placeholder="Search prompts, terms, preferences and conclusions" value={query} onChange={e=>filter(e.target.value)}/>
          <button className="button secondary" onClick={()=>edit({title:'',kind:'Prompt',text:''})}>New entry</button>
          {state.items.filter(r=>[r.title,r.kind,r.text].join(' ').toLowerCase().includes(query.toLowerCase())).map(r=><article key={r.id}>
            <strong>{r.kind} · {r.title}</strong><p>{r.text}</p>
            <div className="at-actions">
              {r.kind==='Prompt'&&<button className="text-button" onClick={()=>{close();fill(r.text);}}>Use prompt</button>}
              <button className="text-button" disabled={busy} onClick={()=>edit(r)}>Edit</button>
              <button className="text-button" disabled={busy} onClick={()=>{if(confirm('Delete this library entry?'))update({kind:'delete',id:r.id});}}>Delete</button>
            </div>
          </article>)}
        </>}
      </>}
    </section>
  </Modal>,document.body);
}
