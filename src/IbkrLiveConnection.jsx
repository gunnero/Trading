import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {useConnectionStatus} from './useConnectionStatus';

async function readStatus(){
  const response=await apiFetch('/api/market/ibkr-preview?view=status',{signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error('IBKR status check failed.');
  const result=await response.json();
  if(!['disabled','connecting','connected','unavailable'].includes(result.status)||!Number.isInteger(result.liveCount))
    throw Error('IBKR status unavailable.');
  return result;
}

export function useIbkrLiveStatus(){
  return useConnectionStatus(readStatus,5000,{visibleOnly:true});
}

export function ibkrLiveHealth({state,error}){
  if(error)return {label:'Status unavailable',message:'DESK could not check TWS.',tone:'warn'};
  if(!state)return {label:'Checking',message:'Checking Mac TWS.'};
  if(state.status==='disabled')return {label:'Not configured',message:'Mac TWS is not configured in DESK.',tone:'neutral'};
  if(state.status==='connecting')return {label:'Connecting',message:'Waiting for Mac TWS.',tone:'neutral'};
  if(state.status==='unavailable')return {label:'Disconnected',message:'Mac TWS unreachable. Retrying automatically.',tone:'warn'};
  if(state.liveCount===0)return {label:'Connected',message:'No fresh quotes right now.',tone:'neutral'};
  return {label:'Live',message:`${state.liveCount} of ${state.trackedCount} tracked symbols live`,tone:'good'};
}

export function IbkrLiveConnection({connection}){
  const {state,error}=connection;
  const {clockDate,clockTime,zoneLabel}=useDisplayTime();
  const stamp=value=>value?`${clockDate(value)}, ${clockTime(value,true)} · ${zoneLabel}`:'—';
  return <div className="connection-details">
    <dl className="connection-facts">
      <div><dt>Connection</dt><dd>Mac TWS</dd>{!error&&state?.connectionCode&&<dd className="connection-note">IBKR code {state.connectionCode}</dd>}</div>
      <div><dt>Last fresh quote</dt><dd>{stamp(error?null:state?.lastQuoteAt)}</dd></div>
      <div><dt>Last check</dt><dd>{stamp(state?.checkedAt)}</dd></div>
      <div><dt>Fallback</dt><dd>Yahoo Finance</dd><dd className="connection-note">Used when an IBKR quote is unavailable and Yahoo covers the symbol.</dd></div>
    </dl>
  </div>;
}
