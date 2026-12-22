import {useState} from 'react';
import {apiFetch} from './auth-client';
import {Modal} from './DeskModal';

const url='/api/journal/charts';
async function capture(frame){
  const layers=frame.querySelectorAll('.price-chart canvas');
  const original=frame.querySelector('.drawing-overlay');
  if(!layers.length||!original)throw Error('Wait for the chart to load.');
  const {width,height}=original.getBoundingClientRect();
  if(!width||!height)throw Error('Show the chart first.');
  const canvas=document.createElement('canvas');
  const scale=Math.min(2,2400/width,1600/height);
  canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  const context=canvas.getContext('2d');
  context.scale(scale,scale);
  for(let node=frame;node;node=node.parentElement){
    const color=getComputedStyle(node).backgroundColor;
    if(color!=='rgba(0, 0, 0, 0)'&&color!=='transparent'){
      context.fillStyle=color;context.fillRect(0,0,width,height);break;
    }
  }
  for(const layer of layers)context.drawImage(layer,0,0,width,height);
  const svg=original.cloneNode(true);
  svg.querySelectorAll('circle,.drawing-surface').forEach(element=>element.remove());
  for(const prop of ['--panel','--green','--red'])svg.style.setProperty(prop,getComputedStyle(original).getPropertyValue(prop));
  svg.style.font='12px sans-serif';
  const image=new Image();
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
  await image.decode();
  context.drawImage(image,0,0,width,height);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob||blob.size>2097152)throw Error('Chart too large. Reduce the chart width and try again.');
  return blob;
}

export function CaptureChart({frame,scope,disabled}){
  const [message,setMessage]=useState(''),[saving,setSaving]=useState(false);
  async function save(){
    setSaving(true);setMessage('');
    try{
      const body=await capture(frame.current);
      const response=await apiFetch(url+'?scope='+encodeURIComponent(scope),{method:'POST',body,signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error((await response.json()).message||'Capture failed.');
      setMessage('Saved in Journal → Chart captures');
    }catch(error){setMessage(error.message||'Capture failed.');}
    finally{setSaving(false);}
  }
  return <><button type="button" disabled={saving||disabled} onClick={save}>{saving?'Saving…':'Save chart to Journal'}</button>
    {message&&<span role="status">{message}</span>}</>;
}

const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Skopje',dateStyle:'medium',timeStyle:'short'});
export function JournalCharts(){
  const [open,setOpen]=useState(false),[list,setList]=useState(null),[error,setError]=useState('');
  async function show(){
    setOpen(true);setList(null);setError('');
    try{
      const result=await apiFetch(url);
      if(!result.ok)throw Error();
      setList(await result.json());
    }catch{setError('Could not load saved charts.');}
  }
  async function remove(id){
    if(!window.confirm('Delete this saved chart from your journal?'))return;
    try{
      const result=await apiFetch(url+'?id='+id,{method:'DELETE'});
      if(!result.ok)throw Error();
      setList(previous=>previous?.filter(item=>item.id!==id));setError('');
    }catch{setError('Could not delete chart.');}
  }
  return <>
    <button type="button" onClick={show}>Chart captures</button>
    {open&&<Modal wide title="Chart captures" subtitle="Private snapshots · Saved time in Skopje · Prices may be historical or delayed" onClose={()=>setOpen(false)}>
      <div style={{padding:16,overflowY:'auto',maxHeight:'65vh'}}>
        {error&&<p role="alert">{error}</p>}
        {!list&&!error&&<p role="status">Loading captures…</p>}
        {list?.length===0&&<p>Open Drawing tools on a chart and choose Save chart to Journal.</p>}
        {list?.map(({id,symbol,frame,savedAt})=><figure key={id} style={{margin:'0 0 24px'}}>
          <figcaption>{symbol} · {frame} · {time.format(savedAt)} <button type="button" className="text-button" onClick={()=>remove(id)}>Delete capture</button></figcaption>
          <img alt={symbol+' '+frame+' saved chart'} loading="lazy" src={url+'?id='+id} style={{display:'block',width:'100%',height:'auto',marginTop:8}}/>
        </figure>)}
      </div>
    </Modal>}
  </>;
}
