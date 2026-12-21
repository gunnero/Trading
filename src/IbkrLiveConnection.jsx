import {FeedWarning,WarningSound} from './FeedWarning';
import {chainClock} from './data/option-chain.mjs';
import {createContext,useContext} from 'react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {useConnectionStatus} from './useConnectionStatus';

async function readStatus(passive=false){
  const response=await apiFetch('/api/market/ibkr-preview?view=status'+(passive?'&passive=1':''),{signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error('IBKR status check failed.');
  const result=await response.json();
  if(!['idle','disabled','connecting','connected','unavailable'].includes(result.status)||!Number.isInteger(result.liveCount))
    throw Error('IBKR status unavailable.');
  return result;
}

const idle=async()=>null;
export const readPassive=()=>readStatus(true);
const StatusContext=createContext(null);
export const useIbkrLiveStatus=()=>useContext(StatusContext);
export function IbkrStatusProvider({active,connectionsOpen,children}){
  const enabled=active||connectionsOpen;
  const connection=useConnectionStatus(connectionsOpen?readStatus:active?readPassive:idle,enabled?5000:0,{visibleOnly:true});
  const {label}=ibkrLiveHealth(connection);
  const open=enabled&&chainClock(Date.now(),'stock').open;
  return <StatusContext.Provider value={enabled?connection:null}>
    {children}
    {enabled&&<FeedWarning source="market feed" live={open&&label==='Live'}
      loss={open&&!['Checking','Idle','Not configured'].includes(label)&&(label==='Connected'?'No fresh quotes':label)}/>}
  </StatusContext.Provider>;
}

export function IbkrIndicator({compact,onOpen}){
  const connection=useIbkrLiveStatus();
  const {clockTime,zoneLabel,journalStamp}=useDisplayTime();
  if(!connection)return null;
  const {state,error}=connection;
  const {label,message,tone}=ibkrLiveHealth(connection);
  const quote=!error&&(state?.lastQuoteAt||state?.lastTradeAt);
  const at=quote||state?.checkedAt;
  const time=at?(quote?'Quote ':'Check ')+clockTime(at,true):'';
  const detail=message+(at?' · '+journalStamp(at)+' '+zoneLabel:'');
  return <button className={'ibkr-indicator '+(compact?'ibkr-compact':'ibkr-sidebar')} onClick={onOpen}
    title={detail} aria-label={'IBKR market feed · '+label+' · '+detail+'. Open connections'}>
    <strong className={tone==='good'?'green':tone==='warn'?'amber':''}>IBKR · {label}{label==='Live'?' '+state.liveCount+'/'+state.trackedCount:''}</strong>
    {time&&<span>{time}</span>}
  </button>;
}

export function ibkrLiveHealth({state,error}){
  if(error)return {label:'Status unavailable',message:'DESK could not check TWS.',tone:'warn'};
  if(!state)return {label:'Checking',message:'Checking Mac TWS.'};
  if(state.status==='idle')return {label:'Idle',message:'No active market quote stream.'};
  if(state.status==='disabled')return {label:'Not configured',message:'Mac TWS is not configured in DESK.',tone:'neutral'};
  if(state.status==='connecting')return {label:'Connecting',message:'Waiting for Mac TWS.',tone:'neutral'};
  if(state.status==='unavailable')return {label:'Disconnected',message:'Mac TWS unreachable. Retrying automatically.',tone:'warn'};
  if(!state.liveCount&&state.delayed)return {label:'Delayed',message:'TWS reports delayed quotes.',tone:'warn'};
  if(!state.liveCount&&state.frozen)return {label:'Frozen',message:'TWS reports frozen quotes.',tone:'warn'};
  if(!state.liveCount&&state.lastTradeAt)return {label:'Stale',message:'No current quotes. Showing last trade time.',tone:'warn'};
  if(state.liveCount===0)return {label:'Connected',message:'No fresh quotes right now.',tone:'neutral'};
  return {label:'Live',message:`${state.liveCount} of ${state.trackedCount} tracked symbols live`,tone:'good'};
}

export function IbkrLiveConnection({connection}){
  const {state,error}=connection;
  const {clockDate,clockTime,zoneLabel}=useDisplayTime();
  const stamp=value=>value?`${clockDate(value)}, ${clockTime(value,true)} · ${zoneLabel}`:'—';
  return <div className="connection-details">
    <WarningSound/>
    <dl className="connection-facts">
      <div><dt>Connection</dt><dd>Mac TWS</dd>{!error&&state?.connectionCode&&<dd className="connection-note">IBKR code {state.connectionCode}</dd>}</div>
      <div><dt>Last fresh quote</dt><dd>{stamp(error?null:state?.lastQuoteAt)}</dd></div>
      <div><dt>Last check</dt><dd>{stamp(state?.checkedAt)}</dd></div>
      <div><dt>Fallback</dt><dd>Yahoo Finance</dd><dd className="connection-note">Used when an IBKR quote is unavailable and Yahoo covers the symbol.</dd></div>
    </dl>
  </div>;
}
