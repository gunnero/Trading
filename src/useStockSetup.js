import {useScanRules} from './ScanRules';
import {visiblePoll} from './visiblePoll';
import {marketRead} from './market-read';
import {useEffect,useState} from 'react';
import {matchingInstrument} from './data/market.js';
import {quoteKey} from './data/quotes.mjs';
import {LEVEL_FRAMES} from './data/zone-roles.mjs';
import {evaluateRetest} from './data/retests.mjs';

// Shared by company details and the level library's independent setup dialog.
export function useStockSetup(...args){
  return useStockSetupDetails(...args).setup;
}

export function useStockSetupDetails(entry,sheet,interval,enabled=true,{breakFrom}={}){
  const symbol=quoteKey(entry),instrument=enabled?matchingInstrument(entry,sheet):null,frame=interval==='source'?LEVEL_FRAMES[instrument?.timeframe]:interval;
  const sourceDate=instrument?.sourceDate||sheet.date;
  const data=useSetupData(symbol,frame,sourceDate,!!instrument);
  const {versions,rules,error}=useScanRules(!!instrument);
  const setup=error||(!versions&&instrument)?{stage:error?'unavailable':'loading',timeframe:frame,message:error||'Reading saved scan rules…'}:
    evaluateRetest(instrument,sourceDate,data,Date.now(),{breakFrom,rules});
  return {instrument,sourceDate,frame,data,setup};
}

export function useSetupData(symbol,frame,sourceDate,enabled){
  const key=enabled?JSON.stringify([symbol,sourceDate,frame]):null,[state,setState]=useState({key:null});
  useEffect(()=>{
    if(!key||!frame)return;
    const controller=new AbortController();let busy=false;
    async function load(){
      if(busy||document.hidden)return;busy=true;let data;
      try{
        data=await marketRead('/api/market/setup?'+new URLSearchParams({symbol,interval:frame,from:sourceDate}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
        if(data.symbol!==symbol||data.timeframe!==frame||data.from!==sourceDate)throw Error();
      }catch{data={status:'unavailable',timeframe:frame};}
      if(!controller.signal.aborted)setState({key,data});busy=false;
    }
    const stop=visiblePoll(load,60000);
    return()=>{controller.abort();stop();};
  },[key]);
  return key && state.key===key ? state.data : {status:'loading',timeframe:frame};
}
