import {useEffect,useState} from 'react';
import {Modal} from './DeskModal';
import {contractLabel} from './data/option-chain.mjs';
import {optionRequest,useOptions} from './useOptionChain';
import {useDisplayTime} from './DisplayTime';

const empty={reason:'',waiting:'',mood:''};
const fields={reason:'Why I entered or am watching',waiting:'What I’m waiting for',mood:'How I feel'};

export function AddTradeNote({item}){
  const [open,show]=useState(false),[draft,set]=useState(empty),[busy,wait]=useState(false);
  const [error,report]=useState(''),[saved,done]=useState(false);
  async function save(e){
    e.preventDefault();
    if(busy)return;
    report('');wait(true);
    try{
      await optionRequest('trade-notes',new AbortController().signal,{...draft,action:'add',key:item.key});
      set(empty);show(false);done(true);
      window.dispatchEvent(new Event('desk:trade-notes'));
    }catch(err){report(err.message);}finally{wait(false);}
  }
  return <>
    <button className="text-button" onClick={()=>{show(true);done(false);}}>Add note</button>
    {saved&&<small role="status">Saved in Journal · Plans</small>}
    {open&&<Modal title="Live trade note" subtitle={contractLabel(item)+' · '+item.expiry} onClose={()=>{if(!busy)show(false);}}>
      <form className="trade-note-form" onSubmit={save}>
        {Object.entries(fields).map(([key,title])=><label key={key}>{title}
          <textarea maxLength={300} rows={key==='mood'?1:2} value={draft[key]} disabled={busy}
            onChange={e=>set({...draft,[key]:e.target.value})}/></label>)}
        <small>Private contract note. Saving records the time and leaves broker records unchanged.</small>
        {error&&<p role="alert">{error}</p>}
        <button className="button primary" disabled={busy||!Object.values(draft).some(s=>s.trim())}>Save note</button>
      </form>
    </Modal>}
  </>;
}

export function NoteList({notes,remove}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  return <div className="trade-notes">{notes.map(n=><article key={n.id}>
    <strong>{contractLabel(n)} · {n.expiry}</strong>
    <small>{journalStamp(n.at)} {zoneLabel}</small>
    {Object.keys(fields).map(k=>n[k]&&<p key={k}><b>{fields[k]}</b> {n[k]}</p>)}
    {remove&&<button className="text-button" onClick={()=>remove(n)}>Delete note</button>}
  </article>)}</div>;
}

export function JournalNotes(){
  const [open,show]=useState(false),[revision,set]=useState(0),[error,report]=useState('');
  const [limit,more]=useState(20);
  const {notes,status}=useOptions(open?'trade-notes':null,revision,60000);
  useEffect(()=>{
    function refresh(){set(n=>n+1);}
    window.addEventListener('desk:trade-notes',refresh);
    return ()=>window.removeEventListener('desk:trade-notes',refresh);
  },[]);
  async function remove(note){
    if(!window.confirm('Delete this '+contractLabel(note)+' note?'))return;
    report('');
    try{
      await optionRequest('trade-notes',new AbortController().signal,{action:'delete',id:note.id});
      set(n=>n+1);
    }catch(err){report(err.message);}
  }
  return <details className="journal-live-notes" onToggle={e=>show(e.currentTarget.open)}>
    <summary>Live trade notes</summary>
    {error&&<p role="alert">{error}</p>}
    {notes?.length?<><NoteList notes={notes.slice(0,limit)} remove={remove}/>
      {notes.length>limit&&<button className="text-button" onClick={()=>more(limit+20)}>Show earlier notes</button>}</>:
      <p>{!notes?status==='error'?'Notes unavailable.':'Loading…':'Add a note from Active trade mode.'}</p>}
  </details>;
}
