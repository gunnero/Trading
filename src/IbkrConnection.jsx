import {visiblePoll} from './visiblePoll';
import {useEffect,useState} from 'react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {useConnectionStatus} from './useConnectionStatus';
import './ibkr-journal.css';

export async function ibkrRequest(path,body,method=body===undefined?'GET':'POST'){
  const response=await apiFetch(path,{method,headers:{'Content-Type':'application/json','X-Opening-Bell-Client':'web'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
  const data=await response.json();if(!response.ok)throw Error(data.message||'IBKR journal unavailable.');return data;
}
const endpoint='/api/settings/ibkr-journal';
const reportZones=['America/New_York','Europe/Skopje','Europe/London','UTC'];
const readStatus=()=>ibkrRequest(endpoint);
export function useIbkrConnectionStatus(pollMs=3000){
  return useConnectionStatus(readStatus,pollMs);
}
export function IbkrConnection({onTimezoneCorrected}){
  const connection=useIbkrConnectionStatus();
  return <section className="ibkr-connection connection-settings-card" aria-labelledby="ibkr-connection-title">
    <header><h3 id="ibkr-connection-title">IBKR journal connection</h3><span role="status">{connection.state?.syncing?'Syncing reports…':connection.state?.configured?'Connected':connection.state?'Not connected':connection.error?'Unavailable':'Checking connection…'}</span></header>
    <IbkrConnectionDetails connection={connection} onTimezoneCorrected={onTimezoneCorrected}/>
  </section>;
}
export function IbkrConnectionDetails({connection,onTimezoneCorrected}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const {state,error:statusError,replace}=connection;
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[token,setToken]=useState(''),[confirmed,setConfirmed]=useState(false);
  const [corrected,setCorrected]=useState(false),[correctionZone,setCorrectionZone]=useState(''),[correctionConfirmed,setCorrectionConfirmed]=useState(false);
  const [form,setForm]=useState({activityQueryId:'',confirmationQueryId:'',accountId:'',timeZone:'America/New_York'});
  useEffect(()=>{if(state?.config)setForm(state.config);},[JSON.stringify(state?.config)]);
  const edit=(key,value)=>{setForm(f=>({...f,[key]:value}));setConfirmed(false);};
  async function action(kind){
    setBusy(true);setError('');
    try{replace(await ibkrRequest(kind==='sync'?'/api/journal/ibkr/sync':endpoint,kind==='disconnect'?undefined:kind==='sync'?{}:{...form,token},kind==='disconnect'?'DELETE':'POST'));}
    catch(e){setError(e.message);}finally{setToken('');setBusy(false);}
  }
  async function correctTimezone(event){
    event.preventDefault();
    setBusy(true);setError('');setCorrected(false);
    try{
      replace(await ibkrRequest(endpoint,{timeZone:correctionZone,confirmed:correctionConfirmed,revision:state.revision},'PATCH'));
      onTimezoneCorrected?.();
      setCorrectionZone('');setCorrectionConfirmed(false);setCorrected(true);
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  const waiting=busy||state?.syncing;
  const secondsLeft=Math.ceil((Date.parse(state?.nextAt)-Date.now())/1000);
  const next=secondsLeft>0,showRetry=next&&!waiting&&!state?.configured;
  const [,tick]=useState(0);
  useEffect(()=>{
    if(!showRetry)return;
    return visiblePoll(()=>tick(n=>n+1),1000);
  },[showRetry]);
  const hasRecords=state?.executionCount>0||state?.expirationCount>0;
  return <div className="ibkr-connection-details">
    <p>Automatically import USD option executions into the separate IBKR journal every 15 minutes, including while the desk is closed. Reports can lag executions; this is not a live trading feed.</p>
    <details><summary>Set up IBKR Flex reports</summary>
      <ol><li>In IBKR Client Portal, open Performance & Reports → Flex Queries and enable Flex Web Service. Create a token with an expiry suitable for ongoing sync.</li>
        <li>Edit or create an <strong>Activity Flex Query</strong>. In the saved query’s Delivery Configuration, set Format to XML and select the account you want to import. Choose Trades → Executions only and a rolling period covering your entries and exits. Save the query, then copy its ID from the Activity Flex Query list.</li>
        <li>Include Account ID, Asset Class, Currency, Level of Detail, Conid, Underlying Symbol, Expiry, Strike, Put/Call, Multiplier, Quantity, Trade Price, Proceeds, Date/Time (or Trade Date and Trade Time), Buy/Sell, Open/Close Indicator, IB Order ID, IB Execution ID, IB Commission, IB Commission Currency, Taxes, Transaction Type, Notes/Codes and Original Trade ID.</li>
        <li>Use yyyyMMdd dates and HHmmss times with a semicolon separator. Select the report’s actual timezone below; it is independent of your desk display timezone.</li>
        <li>Leave the optional Trade Confirmation Query ID blank for the first sync. To add newer fills later, save a separate <strong>Trade Confirmation Flex Query</strong> in XML with Execution detail, equivalent fields (Price, Commission, Commission Currency, Tax, Code, Order ID and Exec ID), canceled trades and audit fields included, and a rolling recent period. The Activity query reconciles the final fees.</li></ol>
      <p>Matching uses FIFO within each account and option contract. DESK can match reported expirations with zero Trade Price and zero Proceeds. Other lifecycle events appear under Lifecycle review. Corrections pause the sync for review. Missing fee information stays unknown.</p>
      <a href="https://www.ibkrguides.com/clientportal/performanceandstatements/flex-web-service.htm" target="_blank" rel="noreferrer">IBKR Flex Web Service instructions ↗</a>
    </details>
    {state?.lastSuccess&&<p>Last successful sync: {journalStamp(state.lastSuccess)} {zoneLabel} · {state.executionCount} executions{state.expirationCount>0&&` · ${state.expirationCount} reported expirations`} · {state.tradeCount} matched/open records.</p>}
    {!waiting&&state?.configured&&state.nextAt&&<p className="small-copy">Next automatic attempt: {journalStamp(state.nextAt)} {zoneLabel}.</p>}
    {state?.message&&<p role="status" className="amber">{state.message}</p>}
    <form onSubmit={e=>{e.preventDefault();action('connect');}}>
      <div className="ibkr-fields">
        <label>Flex Web Service token<input type="password" autoComplete="off" spellCheck={false} value={token} onChange={e=>setToken(e.target.value.trim())} required pattern="[0-9]{10,128}" maxLength={128} disabled={waiting}/></label>
        <label>Activity Query ID<input value={form.activityQueryId} onChange={e=>edit('activityQueryId',e.target.value.trim())} required pattern="[0-9]{1,20}" maxLength={20} disabled={waiting}/></label>
        <label>Trade Confirmation Query ID (optional)<input value={form.confirmationQueryId} onChange={e=>edit('confirmationQueryId',e.target.value.trim())} pattern="[0-9]{1,20}" maxLength={20} disabled={waiting}/></label>
        <label>IBKR account ID<input value={form.accountId} onChange={e=>edit('accountId',e.target.value.trim())} required maxLength={32} disabled={waiting||hasRecords||state?.lifecycleReview?.length>0}/></label>
        <label>IBKR report timezone<select aria-label="IBKR report timezone" value={form.timeZone} onChange={e=>edit('timeZone',e.target.value)} disabled={waiting||hasRecords}>{reportZones.map(zone=><option key={zone}>{zone}</option>)}</select></label>
      </div>
      <label className="ibkr-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} required disabled={waiting}/>I checked that this is the timezone used in my IBKR reports.</label>
      <p className="small-copy">The token stays encrypted on the server, outside journal and workspace exports. Enter it here, not in chat. Disconnecting keeps imported trades and notes. One IBKR account is supported by this connection.</p>
      {showRetry&&<p className="small-copy" id="ibkr-retry">You can retry after {journalStamp(state.nextAt)} {zoneLabel}. <strong role="timer">Retry in {Math.floor(secondsLeft/60)}:{String(secondsLeft%60).padStart(2,'0')}</strong></p>}
      <div className="connection-actions"><button className="button primary" type="submit" aria-describedby={showRetry?'ibkr-retry':undefined} disabled={waiting||next||!confirmed||!token}>{state?.configured?'Replace connection & sync':'Connect & sync'}</button>
        {state?.configured&&<><button className="button outline" type="button" disabled={waiting||next} onClick={()=>action('sync')}>Sync now</button><button className="text-button" type="button" disabled={waiting} onClick={()=>{if(confirm('Disconnect IBKR automatic sync? Imported trades and notes will remain.'))action('disconnect');}}>Disconnect</button></>}
      </div>
    </form>
    {hasRecords&&state?.config&&<details>
      <summary>Correct saved execution timezone</summary>
      <p>Check the timezone in the footnotes of your IBKR Activity Statement. Choose the report timezone to correct saved fill times while keeping the matched trades and notes. DESK displays the corrected fills in {zoneLabel}.</p>
      <form onSubmit={correctTimezone}>
        <div className="ibkr-fields"><label>Correct report timezone<select aria-label="Correct report timezone" value={correctionZone} required disabled={waiting}
          onChange={event=>{setCorrectionZone(event.target.value);setCorrectionConfirmed(false);setCorrected(false);}}>
          <option value="">Choose report timezone</option>
          {reportZones.filter(zone=>zone!==state.config.timeZone).map(zone=><option key={zone}>{zone}</option>)}
        </select></label></div>
        <label className="ibkr-confirm"><input type="checkbox" checked={correctionConfirmed} required disabled={waiting||!correctionZone}
          onChange={event=>setCorrectionConfirmed(event.target.checked)}/>I verified the new timezone against my IBKR statement.</label>
        <button type="submit" className="button outline" disabled={waiting||!correctionZone||!correctionConfirmed}>Correct fill times</button>
        {corrected&&<p role="status">Fill times corrected. Reopen a trade in the IBKR journal to see its replay.</p>}
      </form>
    </details>}
    {(error||statusError)&&<p role="alert" className="amber">{error||statusError}</p>}
  </div>;
}
