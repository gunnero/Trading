import {useEffect,useState,useRef} from 'react';
import {apiFetch} from './auth-client';
import {defaultRules,checkedRules,fields,versionAt} from './data/scan-rules.mjs';
import {visiblePoll} from './visiblePoll';
import {useDisplayTime} from './DisplayTime';

const endpoint='/api/scan-rules';
export function useScanRules(active){
  const [versions,apply]=useState(null),[error,notify]=useState(''),[pending,mark]=useState(false);
  const busy=useRef(false);
  useEffect(()=>{
    if(!active)return;
    const controller=new AbortController();
    async function read(){
      if(busy.current)return;
      try{
        const result=await apiFetch(endpoint,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
        if(!result.ok)throw Error();
        const next=await result.json();
        if(controller.signal.aborted||busy.current)return;
        apply(old=>old&&old.length>=next.length?old:next);
        notify('');
      }catch{if(!controller.signal.aborted)notify('Rule history unavailable. Check the active version before using the scan.');}
    }
    const stop=visiblePoll(read,60000);
    return ()=>{stop();controller.abort();};
  },[active]);
  const version=versions?.at(-1);
  async function save(input){
    if(busy.current||!versions)return;
    const rules=checkedRules(input);
    busy.current=true;mark(true);
    try{
      const result=await apiFetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules,revision:versions.length}),signal:AbortSignal.timeout(12000)});
      if(result.status===409)throw Error('Rules changed elsewhere. Wait for the current version before saving again.');
      if(!result.ok)throw Error('Could not save rules. Check your connection.');
      apply(await result.json());notify('');
    }finally{busy.current=false;mark(false);}
  }
  return {versions,version,rules:version?.rules||defaultRules,error,save,pending};
}

function Summary({version}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const rule=version.rules;
  return <p>v{version.id} · {clockStamp(version.at)} {zoneLabel} · {rule.confirm} closes · {rule.window} bar window · {rule.fresh} bars fresh · {rule.widths} widths · {rule.floorPct}% floor · {rule.ema?'EMA on':'EMA off'} · {rule.vwap?'VWAP on':'VWAP off'}</p>;
}

export function TradeRules({entryAt,ruleVersion}){
  const [open,toggle]=useState(false);
  const {versions,error}=useScanRules(open&&!ruleVersion?.id);
  const version=ruleVersion?.id?ruleVersion:versions&&versionAt(versions,entryAt);
  return <details className="review-disclosure" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>Overview rules at entry</summary>
    {open&&<div>
      {ruleVersion?.id?<p>Saved with this entry’s evidence.</p>:<p>No exact version linked. The review uses desk defaults. Earlier saved versions are shown for reference only.</p>}
      {error||(version?<Summary version={version}/>:!versions?'Loading rule history…':'No version was recorded before this entry.')}
      <p>Saved configuration at the recorded entry time. This does not establish that the trade followed these rules.</p>
    </div>}
  </details>;
}

export function ScanRules({profile}){
  const {rules,versions,pending,save,version}=profile;
  const [draft,set]=useState(rules),[message,notify]=useState('');
  async function submit(e){
    e.preventDefault();
    try{await save(draft);}
    catch(error){notify(error.message);}
  }
  return <form onSubmit={submit} className="scan-editor">
    <strong>Overview scan · {version?'v'+version.id:'Desk defaults'}</strong>
    <p>Applies to live setup scans, interval comparisons and setup alerts. New journal evidence uses the saved version at entry. Alerts wait for a new confirmation after changes.</p>
    <fieldset disabled={pending||!versions}>
      {fields.map(([key,label,min,max,step])=><label key={key}>{label}
        <input type="number" required min={min} max={max} step={step} value={draft[key]}
          onChange={e=>set({...draft,[key]:e.target.value===''?'':Number(e.target.value)})}/>
      </label>)}
      {['ema','vwap'].map(key=><label key={key}>Require {key==='ema'?'EMA 9/21':'session VWAP'}
        <input type="checkbox" checked={draft[key]} onChange={e=>set({...draft,[key]:e.target.checked})}/>
      </label>)}
      <div><button type="submit" className="button primary">Save scan rules</button>
        <button type="button" className="text-button" onClick={()=>set(defaultRules)}>Load defaults</button></div>
    </fieldset>
    {message&&<p role="alert">{message}</p>}
    {version&&<><Summary version={version}/>
      <select aria-label="Load earlier scan rules" value="" onChange={e=>set(versions[Number(e.target.value)-1].rules)}>
        <option disabled value="">Load a saved version…</option>
        {[...versions].reverse().map(item=><option key={item.id} value={item.id}>v{item.id} · {item.at.slice(0,16).replace('T',' ')} UTC</option>)}
      </select></>}
  </form>;
}
