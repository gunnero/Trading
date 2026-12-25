import {useEffect,useState} from 'react';
import {apiFetch} from './auth-client';
import './private-records.css';

export function useRecords(path='/api/journal/reviews',request=apiFetch){
  const [state,apply]=useState(null),[busy,set]=useState(false),[error,report]=useState('');
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const life=new AbortController();
    apply(null);report('');
    const timer=setTimeout(()=>{
      life.abort();
      report('Loading saved records timed out.');
    },15000);
    request(path,{signal:life.signal}).then(async response=>{
      if(!response.ok)throw Error();
      const next=await response.json();
      if(!Number.isSafeInteger(next.revision)||next.revision<0||!Array.isArray(next.entries)||
        !next.entries.every(row=>typeof row?.key==='string'&&row.value&&typeof row.value==='object')||
        !Array.isArray(next.files)||(next.history!==undefined&&!Array.isArray(next.history)))throw Error();
      if(!life.signal.aborted)apply(next);
    }).catch(()=>{if(!life.signal.aborted)report('Saved records unavailable. Reopen to try again.');})
      .finally(()=>clearTimeout(timer));
    return ()=>{clearTimeout(timer);life.abort();};
  },[path,request,attempt]);
  async function change(key,value,attachment){
    if(!state||busy)return false;
    const {revision}=state;
    set(true);report('');
    try{
      const {file,label,remove}=attachment||{};
      const type=file&&({'image/jpeg':'jpg','image/png':'png','application/pdf':'pdf'})[file.type];
      if(file&&(!type||file.size>3145728))throw Error('Choose a PNG, JPEG or PDF up to 3 MB.');
      const response=await request(path+(file?'?'+new URLSearchParams({key,label,type,revision}):''),{
        method:'POST',body:file||JSON.stringify({key,value,remove,revision}),headers:{'Content-Type':file?.type||'application/json'}
      });
      const next=await response.json();
      if(!response.ok)throw Error(next.message||'Unable to save.');
      apply(next);return true;
    }catch(err){report(err.message);return false;}finally{set(false);}
  }
  async function download(file){
    try{
      const response=await request(path+'?download='+encodeURIComponent(file.id));
      if(!response.ok)throw Error();
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await response.blob());link.download='desk-'+file.id+'.'+file.ext;link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    }catch{report('Unable to download attachment.');}
  }
  return {retry:()=>retry(n=>n+1),ready:!!state,busy:busy||!state,error,entries:state?.entries||[],history:state?.history||[],files:state?.files||[],change,download};
}

export function RecordStatus({records,label}){
  if(records.ready)return records.error?<p role="alert">{records.error}</p>:null;
  if(!records.error)return <p role="status">Loading {label}…</p>;
  return <p role="alert">Could not load {label}. <button className="text-button" type="button"
    onClick={records.retry}>Retry {label}</button></p>;
}

export function Attachments({records,scope}){
  const [stage,choose]=useState('Before');
  return <details>
    <summary>Private attachments · {records.files.filter(f=>f.key===scope).length}</summary>
    <div className="record-line">
      <select aria-label="Attachment category" value={stage} onChange={e=>choose(e.target.value)}>
        {['Before','During','After','Statement','Receipt','Other'].map(s=><option key={s}>{s}</option>)}
      </select>
      <label>PNG, JPEG or PDF · 3 MB <input disabled={records.busy} type="file" accept="image/png,image/jpeg,application/pdf"
        onChange={e=>{
          const file=e.target.files[0];e.target.value='';
          if(file)records.change(scope,null,{file,label:stage+' · '+file.name.slice(0,90)});
        }}/></label>
    </div>
    {records.files.filter(f=>f.key===scope).map(f=><div className="record-line" key={f.id}>
      <button type="button" className="text-button" onClick={()=>records.download(f)}>{f.label}</button>
      <button type="button" disabled={records.busy} className="text-button" onClick={()=>{if(confirm('Delete this attachment?'))records.change(scope,null,{remove:f.id});}}>Remove</button>
    </div>)}
  </details>;
}
