import {useEffect,useState} from 'react';
import {apiFetch} from './auth-client';

export async function optionRequest(path,signal,input){
  const response=await apiFetch('/api/options/'+path,{signal:AbortSignal.any([signal,AbortSignal.timeout(32000)]),
    ...(input&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)})});
  const data=await response.json();
  if(!response.ok)throw Error(data.message||'Options data unavailable.');
  return data;
}

export function useOptions(path,refresh,ms,claim=false){
  const key=path+'|'+refresh;
  const [state,set]=useState({});
  useEffect(()=>{
    if(!path){set({});return;}
    const life=new AbortController();
    let busy=false,first=true,timer;
    async function load(){
      if(document.hidden||busy||life.signal.aborted)return;
      busy=true;
      clearTimeout(timer);
      let next;
      try{
        next=await optionRequest(path+(first&&claim?'&select=1':''),life.signal);
        first=false;
      }catch(error){next={status:'error',message:error.message};}
      if(life.signal.aborted)return;
      set({key,data:next});
      busy=false;
      const delay=path.split('?')[0]==='walls'?(next.poll===2000?2000:15000):
        next.status==='loading'?1000:next.status==='offline'?6000:next.reason==='busy'?3000:ms;
      timer=setTimeout(load,delay);
    }
    function change(){
      if(document.hidden){clearTimeout(timer);set({});}
      else void load();
    }
    load();
    document.addEventListener('visibilitychange',change);
    return ()=>{life.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',change);};
  },[key,ms,claim,path]);
  return state.key===key?state.data:{status:'loading'};
}
