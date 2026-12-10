import {useEffect,useRef,useState} from 'react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {stageLabel} from './data/retests.mjs';
import {formatPrice,zoneText} from './data/market';

const decisions={take:'Take setup',wait:'Wait',skip:'Skip'};

export function DeskReplayJournal({listing,run,result}) {
  const [open,setOpen]=useState(false);
  const [entries,setEntries]=useState(null);
  const [error,setError]=useState('');
  const {clockStamp,zoneLabel}=useDisplayTime();
  const active=useRef(null);
  useEffect(()=>{
    if (!open) return;
    const controller=new AbortController();
    active.current=controller;
    const url='/api/desk/replay-checkpoints?'+new URLSearchParams({listing});
    apiFetch(url,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])}).then(async response=>{
      if (!response.ok) throw Error('Replay journal is unavailable.');
      return response.json();
    }).then(data=>{
      if (!controller.signal.aborted) {setEntries(data.checkpoints);setError('');}
    }).catch(err=>{if(!controller.signal.aborted)setError(err.message);});
    return ()=>controller.abort();
  },[listing,open]);
  const current=entries && run && result && entries.find(item=>item.day===run.day && item.candleEnd===result.through &&
    item.zone.low===run.zone.low && item.zone.high===run.zone.high && item.zone.type===run.zone.type);
  const mark=entries?.filter(item=>item.agreement).length;

  return <details className="desk-replay-journal" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Replay journal</summary>
    {open&&<>
      {error&&<p role="alert" className="desk-ai-warning">{error}</p>}
      {entries===null&&!error&&<p className="desk-ai-muted" role="status">Loading replay journal…</p>}
      {entries!==null&&run&&result&&<CheckpointForm key={JSON.stringify([run.day,run.zone,result.through])} initial={current}
        run={run} result={result} listing={listing} signal={active.current?.signal} onSaved={setEntries}/>}
      {entries?.length>0 ? <>
        <p className="desk-ai-muted">{mark} of {entries.length} recent checkpoints agree on whether the setup is ready.</p>
        <ul>{entries.map(item=><li key={item.id}>
          <strong>{clockStamp(item.candleEnd*1000)} {zoneLabel} · {zoneText(item.zone)}</strong>
          <span>You {decisions[item.decision].toLowerCase()} · DESK {stageLabel(item.stage).toLowerCase()} · {item.agreement?'Agree':'Differ'} · Close {formatPrice(item.price)} · {item.provider}</span>
          {item.notes&&<span>{item.notes}</span>}
        </li>)}</ul>
      </> : entries&&<p className="desk-ai-muted">Load a replay and save a decision at a closed candle to start the comparison.</p>}
    </>}
  </details>;
}

function CheckpointForm({initial,run,result,listing,signal,onSaved}) {
  const [decision,setDecision]=useState(initial?.decision || 'wait');
  const [notes,setNotes]=useState(initial?.notes || '');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [failed,setFailed]=useState(false);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);setFailed(false);setMessage('');
    try {
      const response=await apiFetch('/api/desk/replay-checkpoints',{method:'POST',headers:{'Content-Type':'application/json'},
        signal:signal?AbortSignal.any([signal,AbortSignal.timeout(35000)]):AbortSignal.timeout(35000),
        body:JSON.stringify({listing,day:run.day,candleEnd:result.through,zone:run.zone,decision,notes})});
      const data=await response.json();
      if (!response.ok) throw Error(data.message || 'The decision could not be saved.');
      onSaved(data.checkpoints);
      setMessage('Decision saved.');
    } catch (err) {
      if (!signal?.aborted) {setFailed(true);setMessage(err.message || 'The decision could not be saved.');}
    } finally {if(!signal?.aborted)setBusy(false);}
  }
  return <form onSubmit={submit}>
    <div className="desk-review-toolbar">
      <label>Your decision <select value={decision} onChange={event=>setDecision(event.target.value)}>
        {Object.entries(decisions).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <label className="desk-checkpoint-notes">Notes <input value={notes} maxLength={500} onChange={event=>setNotes(event.target.value)}/></label>
      <button type="submit" className="button secondary" disabled={busy}>{busy?'Saving…':initial?'Update decision':'Save decision'}</button>
    </div>
    {message&&<p role={failed?'alert':'status'} className={failed?'desk-ai-warning':'desk-ai-muted'}>{message}</p>}
  </form>;
}
