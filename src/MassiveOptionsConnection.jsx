import {useEffect,useState} from 'react';
import {apiFetch} from './auth-client';

const endpoint='/api/settings/massive-options';

export function MassiveOptionsConnection(){
  const [connection,setConnection]=useState(null),[key,setKey]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    apiFetch(endpoint,{signal:controller.signal}).then(async response=>{
      const result=await response.json();
      if(!response.ok)throw Error(result.message);
      if(!controller.signal.aborted)setConnection(result);
    }).catch(error=>{if(!controller.signal.aborted)setError(error.message);});
    return ()=>controller.abort();
  },[]);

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
      setConnection(result);
    }catch(error){setError(error.message);}
    finally{setBusy(false);setKey('');}
  }

  return <section className="connection-settings-card" aria-label="Massive Options history">
    <h3>Massive Options history</h3>
    <div className="sentiment-connection embedded">
      <p role="status">{connection?.configured?'Connected · historical U.S. option candles':connection?'Disconnected':'Checking connection…'}</p>
      <p id="massive-key-guide">Use an Options API key to load historical premium candles, including expired contracts. Options Basic supplies intraday history after the trading day.</p>
      <a href="https://massive.com/options" target="_blank" rel="noreferrer">Massive Options plans</a>
      <form onSubmit={event=>{event.preventDefault();void update();}}>
        <label>{connection?.configured?'Replace Massive API key':'Massive API key'}
          <input type="password" name="massive-options-api-key" aria-describedby="massive-key-guide" autoComplete="off" spellCheck={false} autoCapitalize="none" minLength={16} maxLength={128} required value={key} disabled={busy} onChange={event=>setKey(event.target.value)}/>
        </label>
        <div className="sentiment-connection-actions">
          <button className="button" disabled={busy||!key.trim()} type="submit">{busy?'Checking…':'Connect Massive'}</button>
          {connection?.configured&&<button className="text-button" disabled={busy} type="button" onClick={()=>void update(true)}>Disconnect Massive</button>}
        </div>
      </form>
      {error&&<p className="small-copy amber" role="alert">{error}</p>}
    </div>
  </section>;
}
