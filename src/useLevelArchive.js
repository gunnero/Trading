import {useEffect,useState} from 'react';
import {apiFetch} from './auth-client';
import {marketDay} from './data/calendar.mjs';

export function useLevelArchive(entryAt,version){
  const day=entryAt?marketDay(entryAt):null;
  const [state,setState]=useState(null);
  useEffect(()=>{
    if(!day)return;
    const controller=new AbortController();
    async function load(){
      let data=null;
      try {
        const response=await apiFetch('/api/workspace/level-evidence?day='+day,
          {signal:AbortSignal.any([controller.signal,AbortSignal.timeout(7500)])});
        if(response.ok)data=await response.json();
      }catch{/* Fall back to the dated selector with unknown import time. */}
      if(!controller.signal.aborted)setState({day,version,data});
    }
    load();
    return ()=>controller.abort();
  },[day,version]);
  return !day?null:state?.day===day&&state.version===version?state.data:undefined;
}
