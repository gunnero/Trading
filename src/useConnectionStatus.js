import {useCallback,useEffect,useRef,useState} from 'react';

export function useConnectionStatus(read,pollMs){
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
    const timer=setInterval(refresh,pollMs);
    return ()=>clearInterval(timer);
  },[refresh,pollMs]);
  return {state,error,refresh,replace};
}
