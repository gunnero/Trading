import {useRef,useState,useSyncExternalStore} from 'react';
import {availableBuild,currentBuild,subscribeBuild} from './build-status';
import {checkContext,checks,checkReport,cleanRun,observeReturns,states,summarizeChecks} from './data/desk-checks.mjs';
import './desk-checks.css';

const storageKey='desk.workflow-checks.v1';
const listeners=new Set();
let run=null,temporary=false,stop;
function save(next){
  run=cleanRun(next);
  try{
    if(run)sessionStorage.setItem(storageKey,JSON.stringify(run));
    else sessionStorage.removeItem(storageKey);
    temporary=false;
  }catch{temporary=true;}
  for(const listener of listeners)listener();
}
function current(){return run;}
function subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);}
function change(fields){if(run)save({...run,...fields});}
function stopCounter(){
  stop?.();stop=null;
  change({armed:false});
}
function startCounter(){
  stop?.();
  stop=observeReturns(window,document,()=>change({returns:Math.min(9999,run.returns+1)}),stopCounter);
  change({armed:true});
}
try{
  run=cleanRun(JSON.parse(sessionStorage.getItem(storageKey)));
  // A document replacement interrupts observation. It cannot establish why
  // the page changed and must never automatically mark a step pass or fail.
  if(run?.armed)change({armed:false,interruptions:Math.min(9999,run.interruptions+1)});
}catch{temporary=true;}

function download(){
  const data=JSON.stringify(checkReport(run),null,2);
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  link.download='desk-workflow-checks.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

function describeContext(info){
  return `${info.browser} ${info.version||'version unavailable'} · ${info.platform} · Desk build ${info.build||'unavailable'}`;
}

function Workflow({session,context,changed}){
  const heading=useRef(null);
  const index=checks.findIndex(c=>c[0]===session.step);
  const [key,label,guidance]=checks[index],counts=summarizeChecks(session);
  const safari=key==='safari'&&(context.browser!=='Safari'||context.platform!=='Mac'||session.device!=='Physical device');
  const [confirm,ask]=useState(false);
  const pending=checks.find(([id],i)=>i>index&&session.outcomes[id]==='Pending')||
    checks.find(([id],i)=>i<index&&session.outcomes[id]==='Pending');
  function select(step){
    change({step});ask(false);
    requestAnimationFrame(()=>heading.current?.focus());
  }
  function decide(result){
    if(session.armed)stopCounter();
    change({outcomes:{...session.outcomes,[key]:result}});
  }
  return <>
    <p className="desk-check-tally" role="status">{counts.Pass} passed · {counts.Fail} failed · {counts.Skipped} skipped · {counts.Pending} pending</p>
    {changed?<p role="alert">Saved run · {describeContext(session)}. The browser or Desk build changed. This run is read-only. Download it before clearing to start a fresh check.</p>:<>
      <label>Check to perform
        <select value={key} onChange={e=>select(e.target.value)}>
          {checks.map(([id,title],i)=><option key={id} value={id}>{i+1}. {title} · {session.outcomes[id]}</option>)}
        </select>
      </label>
      <section className="desk-check-step">
        <h3 ref={heading} tabIndex={-1}>{index+1} of {checks.length} · {label}</h3>
        <p>{guidance}</p>
        {safari&&<p>This step needs native Safari on a confirmed physical Mac. Choose Skipped here.</p>}
        {['positions','reconnect'].includes(key)&&<p>A read-only position snapshot and reconnect were tested separately. Confirm only what you observe here. This checklist never connects to TWS or places an order.</p>}
        {['return','safari'].includes(key)&&<>
          <button type="button" className="button secondary" disabled={safari} onClick={session.armed?stopCounter:startCounter}>
            {session.armed?'Stop return counter':'Start return counter'}
          </button>
          <p>Counts visible, focused returns to Options Chain in this tab for up to 15 minutes. Counters alone cannot verify a preserved selection or explain a reload.</p>
        </>}
        {!!(session.armed||session.returns||session.interruptions)&&<p role="status">Return counter {session.armed?'running':'stopped'} · {session.returns} observed returns · {session.interruptions} interrupted counters</p>}
        <fieldset className="desk-check-decisions">
          <legend>Your observation</legend>
          {states.map(result=><label key={result}>
            <input type="radio" name="workflow-observation" checked={session.outcomes[key]===result}
              disabled={result==='Pass'&&safari} onChange={()=>decide(result)}/>{result}
          </label>)}
        </fieldset>
        <div className="desk-check-actions">
          <button className="button secondary" type="button" disabled={index===0} onClick={()=>select(checks[index-1][0])}>Previous check</button>
          <button className="button secondary" type="button" disabled={index===checks.length-1} onClick={()=>select(checks[index+1][0])}>Next check</button>
          {pending&&<button className="text-button" type="button" onClick={()=>select(pending[0])}>Next pending check</button>}
        </div>
      </section>
    </>}
    <details>
      <summary>Review all observations</summary>
      <ol>{checks.map(([id,title])=><li key={id}><strong>{session.outcomes[id]}</strong> · {changed?title:
        <button type="button" className="text-button" onClick={()=>select(id)}>{title}</button>}</li>)}</ol>
    </details>
    <p>Started {new Date(session.started).toISOString().slice(0,16).replace('T',' ')} UTC · {session.site} · {session.device}</p>
    <p>Skipped and pending checks remain unverified. This file records your observations only. It cannot approve a release.</p>
    <div className="desk-check-actions">
      <button type="button" className="button secondary" disabled={session.armed} onClick={download}>Download sanitized report</button>
      {session.armed&&<button type="button" className="text-button" onClick={stopCounter}>Stop observing returns</button>}
      <button type="button" className="text-button" onClick={()=>ask(true)}>Clear checks</button>
    </div>
    {confirm&&<div className="desk-check-actions">
      <span>Clear this run from the tab?</span>
      <button type="button" className="button secondary" onClick={()=>{stop?.();stop=null;save(null);}}>Confirm clear</button>
      <button type="button" className="text-button" onClick={()=>ask(false)}>Keep results</button>
    </div>}
  </>;
}

export function DeskChecks(){
  const session=useSyncExternalStore(subscribe,current);
  const newer=useSyncExternalStore(subscribeBuild,availableBuild);
  const context=checkContext(navigator.userAgent,currentBuild,navigator.maxTouchPoints);
  const changed=session&&['browser','version','platform','build'].some(field=>session[field]!==context[field]);
  const [site,locate]=useState('Other or unconfirmed'),[device,identify]=useState('Unconfirmed');
  const secure=location.protocol==='https:'&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  return <section className="workspace-panel desk-checks" aria-label="Signed-in workflow checks">
    <details>
      <summary>Signed-in workflow checks{session&&(changed?' · Saved run (read-only)':' · Resume')}</summary>
      <p>Use your normal navigation and return to Settings → Workspace in the same tab. Observe existing records only. Leave orders, messages and connections untouched.</p>
      <p>Current tab · {describeContext(context)}</p>
      {newer&&<p role="status">A newer desk build is available. Each report identifies the build it checked.</p>}
      <p className="workspace-note">{temporary?'Tab storage unavailable. A reload may lose these checks.':'Stored in this tab only.'} The JSON download includes the browser, platform, build, run times, environment selections, counters and check outcomes. It contains no account data or page content. Nothing is sent by this checklist.</p>
      {session?<Workflow session={session} context={context} changed={changed}/>:<>
        <div className="desk-check-actions">
          <label>Site being checked<select value={site} onChange={e=>locate(e.target.value)}>
            <option>Other or unconfirmed</option>
            <option disabled={!secure} value="Production">I confirmed the production site</option>
          </select></label>
          <label>Test device<select value={device} onChange={e=>identify(e.target.value)}>
            <option>Unconfirmed</option><option>Physical device</option><option>Emulated device</option>
          </select></label>
        </div>
        <button type="button" className="button secondary" onClick={()=>save({...context,format:1,started:Date.now(),site,device})}>Start workflow checks</button>
      </>}
    </details>
  </section>;
}
