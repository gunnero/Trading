import {useCallback,useEffect,useRef,useState} from 'react';

export function useConnectionStatus(read,pollMs,{visibleOnly=false}={}){
  const [state,setState]=useState(null),[error,setError]=useState('');
  const request=useRef(0);
  const pending=useRef(null);
  const refresh=useCallback(async()=>{
    if(pending.current!==null)return;
    const version=++request.current;
    pending.current=version;
    try{
      const result=await read();
      if(version===request.current){setState(result);setError('');}
    }catch(error){
      if(version===request.current)setError(error.message);
    }finally{
      if(pending.current===version)pending.current=null;
    }
  },[read]);
  const replace=useCallback(result=>{
    request.current++;
    setState(result);
    setError('');
  },[]);
  useEffect(()=>{
    refresh();
    return ()=>{request.current++;pending.current=null;};
  },[refresh]);
  useEffect(()=>{
    if(!pollMs)return;
    const check=()=>{if(!visibleOnly||!document.hidden)refresh();};
    const timer=setInterval(check,pollMs);
    if(visibleOnly)document.addEventListener('visibilitychange',check);
    return ()=>{
      clearInterval(timer);
      if(visibleOnly)document.removeEventListener('visibilitychange',check);
    };
  },[refresh,pollMs,visibleOnly]);
  return {state,error,refresh,replace};
}
