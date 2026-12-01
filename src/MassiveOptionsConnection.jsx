import {useState} from 'react';
import {apiFetch} from './auth-client';
import {useConnectionStatus} from './useConnectionStatus';

const endpoint='/api/settings/massive-options';

async function readStatus(){
  const response=await apiFetch(endpoint,{signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(!response.ok)throw Error(result.message);
  return result;
}
export function useMassiveConnectionStatus(){
  return useConnectionStatus(readStatus);
}

export function MassiveOptionsConnection({connection}){
  const {state,error:statusError,replace}=connection;
  const [key,setKey]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');

  async function update(disconnect=false){
    setBusy(true);setError('');
    try{
      const response=await apiFetch(endpoint,{
        method:disconnect?'DELETE':'POST',
        headers:{'Content-Type':'application/json','X-Opening-Bell-Client':'web'},
        ...(!disconnect&&{body:JSON.stringify({apiKey:key.trim()})}),
        signal:AbortSignal.timeout(15000),
      });
      const result=await response.json();
      if(!response.ok)throw Error(result.message);
      replace(result);
    }catch(error){setError(error.message);}
    finally{setBusy(false);setKey('');}
  }

  return <div className="massive-connection-details">
      <p id="massive-key-guide">Use an Options API key to load historical premium candles, including expired contracts. Options Basic supplies intraday history after the trading day.</p>
      <a href="https://massive.com/options" target="_blank" rel="noreferrer">Massive Options plans</a>
      <form onSubmit={event=>{event.preventDefault();void update();}}>
        <label>{state?.configured?'Replace Massive API key':'Massive API key'}
          <input type="password" name="massive-options-api-key" aria-describedby="massive-key-guide" autoComplete="off" spellCheck={false} autoCapitalize="none" minLength={16} maxLength={128} required value={key} disabled={busy} onChange={event=>setKey(event.target.value)}/>
        </label>
        <div className="connection-actions">
          <button className="button primary" disabled={busy||!key.trim()} type="submit">{busy?'Checking…':state?.configured?'Replace key':'Connect Massive'}</button>
          {state?.configured&&<button className="text-button" disabled={busy} type="button" onClick={()=>void update(true)}>Disconnect Massive</button>}
        </div>
      </form>
      {(error||statusError)&&<p className="small-copy amber" role="alert">{error||statusError}</p>}
  </div>;
}
