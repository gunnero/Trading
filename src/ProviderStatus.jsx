import {useEffect,useState} from 'react';
import {restoreTransferGrant} from './transfer-grant';
import {apiFetch} from './auth-client';
import {useConnectionStatus} from './useConnectionStatus';

function BankStatus({stamp}){
  const [record,setRecord]=useState(null);
  useEffect(()=>{
    const grant=restoreTransferGrant();
    if(!grant)return;
    const client=new AbortController();
    async function check(){
      if(document.hidden||grant.expires<=Date.now()){setRecord(null);return;}
      try{
        const response=await apiFetch('/api/transfers/status',{signal:client.signal,headers:{'X-Transfers-Token':grant.token}});
        const result=response.ok?await response.json():null;
        if(!client.signal.aborted)setRecord(grant.expires>Date.now()&&!document.hidden?result:null);
      }catch{if(!client.signal.aborted)setRecord(null);}
    }
    check();
    const timer=setTimeout(()=>setRecord(null),Math.max(0,grant.expires-Date.now()));
    document.addEventListener('visibilitychange',check);
    return ()=>{client.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',check);};
  },[]);
  const labels={connected:'Connected',disconnected:'Disconnected','approval-required':'Phone approval required',
    connecting:'Connecting',syncing:'Syncing',unavailable:'Sync failed'};
  return <div className="connection-details">
    {record?<><p>{Object.hasOwn(labels,record.state)?labels[record.state]:'Status unavailable'} · {record.automatic?'Automatic sync':'Manual sync'}</p>
      <p>Last successful import · {stamp(record.lastSuccess)}</p></>:<p>Unlock Transfers to view the latest sync status here.</p>}
    <a href="#settings/transfers">Open Transfers</a>
  </div>;
}

async function read(){
  const response=await apiFetch('/api/provider-status',{signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('Service summary unavailable.');
  return response.json();
}
export const useProviderStatus=()=>useConnectionStatus(read,60000,{visibleOnly:true});

const providers=[
  {id:'whales',name:'Unusual Whales',description:'Individual option trades',cadence:'Options Chain · every minute',
    observed:'Trade feed responded.',access:'Requires option trade access. Only matching single-leg, ask-side trades appear. A successful response can have no matches. Reconnect after a server restart.',href:'options',link:'Open Options Chain'},
  {id:'trading212',name:'Trading 212',description:'Automatic portfolio sync',cadence:'Background sync',
    observed:'Connected accounts have synced.',access:'Shows the most recent successful automatic portfolio read across linked accounts. Check individual accounts for sync dates. This check cannot verify order permissions.',href:'portfolio',link:'Open Portfolio Manager'},
  {id:'openai',name:'OpenAI',description:'Ask DESK and lesson analysis',cadence:'On demand',
    observed:'An AI request succeeded.',access:'A saved key does not confirm available credit or access to every model. Checking status makes no AI request. Local record lookups remain available.',href:'settings/account',link:'Review AI sharing'}
];
const states={
  pending:['Checking','Reading saved status.'],
  disconnected:['Disconnected','No connection configured.'],
  blocked:['Blocked','External AI requests are disabled.'],
  configured:['Configured','No recent successful response recorded.'],
  observed:['Last request OK','A previous request succeeded.','good'],
  denied:['Access denied','Check credentials and permissions.','warn'],
  failed:['Check failed','The most recent request failed.','warn'],
  limited:['Limited','The provider reported a quota or rate limit.','warn'],
  'no-data':['No history','No matching history for the request.','warn'],
  unknown:['Unavailable','Status could not be verified.','warn']
};

export function observedStatus(status,id){
  const record=status.state?.[id];
  const state=status.error?'unknown':!status.state?'pending':Object.hasOwn(states,record?.state)?record.state:'unknown';
  const [label,message,tone]=states[state];
  return {state,updated:record?.lastSuccess,health:{label,message,tone}};
}

export function providerRows(status,stamp){
  const live=providers.map(row=>{
    const {state,updated,health}=observedStatus(status,row.id);
    if(state==='observed')health.message=row.observed;
    if(state==='failed'&&row.id==='trading212')health.message='At least one sync failed.';
    return {...row,updated,health,details:<div className="connection-details">
      <p>{row.access}</p>
      <p className="connection-note">Last success · {stamp(updated)} {row.id!=='trading212'&&' · Since service start'}</p>
      <a href={'#'+row.href}>{row.link}</a>
    </div>};
  });
  return [...live,{
    id:'bank',name:'NLB',description:'Bank transaction imports',cadence:'In Transfers',
    health:{label:'Protected',message:'Sync status requires a Transfers unlock.'},
    details:<BankStatus stamp={stamp}/>
  },{
    id:'imports',name:'Broker statement imports',description:'Vanquish and Trading 212 CFD',cadence:'Manual import',
    health:{label:'File import',message:'No ongoing feed to check.'},
    details:<p>Review the dates and available records for each imported statement in the <a href="#journal">Journal</a>.</p>
  }];
}
