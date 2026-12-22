import {useEffect,useState} from 'react';
import {optionRequest} from './useOptionChain';
import {visiblePoll} from './visiblePoll';
import {useDisplayTime} from './DisplayTime';
import {contractLabel} from './data/option-chain.mjs';

export function PositionMonitor({items,now}){
  const [enabled,setEnabled]=useState(false),[data,setData]=useState(null);
  const {clockTime,zoneLabel}=useDisplayTime();
  const selection=JSON.stringify(items.map(p=>p.key));
  useEffect(()=>{
    if(!enabled)return;
    let pending;
    function clear(){pending?.abort();pending=null;setData(null);}
    function hide(){if(document.hidden)clear();}
    function offline(){clear();setData({selection,error:'Offline. Waiting to recheck TWS positions.'});}
    window.addEventListener('offline',offline);
    document.addEventListener('visibilitychange',hide);
    const stop=visiblePoll(async()=>{
      if(pending)return;
      if(!navigator.onLine)return offline();
      const request=new AbortController();
      pending=request;
      try{
        const response=await optionRequest('plans',AbortSignal.any([request.signal,AbortSignal.timeout(14000)]),
          {action:'positions',confirm:true,keys:JSON.parse(selection)});
        if(!request.signal.aborted&&Array.isArray(response.rows))setData({...response,selection});
      }catch(error){
        if(!request.signal.aborted)setData({selection,error:error.message||'Position feed unavailable.'});
      }finally{if(pending===request)pending=null;}
    },30000);
    return ()=>{
      stop();
      window.removeEventListener('offline',offline);
      document.removeEventListener('visibilitychange',hide);
      pending?.abort();
    };
  },[enabled,selection]);
  const current=enabled&&data?.selection===selection?data:null;
  return <section>
    <button type="button" className="button secondary" aria-pressed={enabled} onClick={()=>{setData(null);setEnabled(!enabled);}}>
      {enabled?'Stop position checks':'Check TWS positions'}</button>
    <p>Read-only · Requests positions across accessible TWS accounts every 30 seconds while visible. Only matching standard USD options appear. Each signed quantity is a separate account. Account IDs stay private.</p>
    {enabled&&(!current?<p role="status">Checking TWS positions…</p>:current.error?<p role="status">{current.error}</p>:
      !(current.at>=now-45000&&current.at<=now+2000)?<p role="status">Position snapshot out of date. Waiting for TWS.</p>:<>
        <strong>TWS snapshot · {clockTime(current.at,true)} {zoneLabel}</strong>
        {items.map(p=>{
          const values=current.rows.find(r=>r.key===p.key)?.quantities;
          return <div key={p.key}>{contractLabel(p)} · {p.expiry} · <b>{!values?'Verify contract again':
            !values.length?'No matching open position reported':values.map(q=>q>0?'+'+q:q).join(' / ')}</b></div>;
        })}
      </>)}
  </section>;
}
