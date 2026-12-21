import {useEffect,useState} from 'react';
import {apiFetch} from './auth-client';

export function useRecords(path,valid){
  const [result,set]=useState(null);
  useEffect(()=>{
    const life=new AbortController();
    async function fetchData(){
      try{
        const response=await apiFetch(path,{signal:AbortSignal.any([life.signal,AbortSignal.timeout(15000)])});
        const data=await response.json();
        if(!response.ok||!valid(data))throw Error();
        if(!life.signal.aborted)set(data);
      }catch{if(!life.signal.aborted)set(false);}
    }
    void fetchData();
    return ()=>life.abort();
  },[path,valid]);
  return result;
}
