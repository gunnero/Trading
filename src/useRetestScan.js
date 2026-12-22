import {useScanRules} from './ScanRules';
import {visiblePoll,sameScanMinute} from './visiblePoll';
import {marketRead} from './market-read';
import {useEffect,useMemo,useRef,useState} from 'react';
import {sessionToken} from './auth-client';
import {chartableEntry,stockEntry} from './data/instruments.mjs';
import {matchingInstrument} from './data/market.js';
import {LEVEL_FRAMES} from './data/zone-roles.mjs';
import {quoteKey} from './data/quotes.mjs';
import {evaluateRetest,topRetest} from './data/retests.mjs';

// Include the primary/custom instruments in the same scan; only stocks/ADRs can win Top/Hot.
export function useRetestScan(watchlist,sheet,interval,customKey,active=true){
  const profile=useScanRules(active);
  const {rules,version}=profile;
  const ready=!!profile.versions&&!profile.error;
  const entries=useMemo(()=>{
    const primary=[{id:'NASDAQ:QQQ',symbol:'QQQ',exchange:'NASDAQ',group:'FUND'},{id:'AMEX:SPY',symbol:'SPY',exchange:'AMEX',group:'FUND'}];
    const list=[...primary,...watchlist.filter(e=>stockEntry(e)||e.id===customKey&&chartableEntry(e))];
    return [...new Map(list.map(e=>[quoteKey(e),e])).values()];
  },[watchlist,customKey]);
  const key=JSON.stringify([entries.map(e=>[e.id,e.group]),sheet,interval,rules,version?.id]),[state,setState]=useState({key:null,status:'loading',results:[]});
  // Overview and Watchlist share one mounted scanner. Keep only its last
  // complete cycle during navigation, never individual prices or failed reads.
  const cycle=useRef(null);
  useEffect(()=>{
    const reset=()=>{cycle.current=null;};
    const events=['offline','online','opening-bell:session-expired','opening-bell:session-restored'];
    for(const event of events)window.addEventListener(event,reset);
    return ()=>{
      reset();
      for(const event of events)window.removeEventListener(event,reset);
    };
  },[key]);
  useEffect(()=>{
    if(!active){setState({key:null,status:'paused',results:[]});return;}
    if(!ready)return;
    const session=sessionToken(),prior=cycle.current;
    const resume=prior?.result&&prior.session===session&&prior.key===key&&!document.hidden&&
      sameScanMinute(prior.started);
    if(resume)setState(prior.result);
    let cancelled=false,busy=false,complete=!!resume;const controller=new AbortController();
    async function refresh(){
      if(busy||document.hidden)return;busy=true;complete=false;
      const pending={};
      cycle.current=pending;
      const started=Date.now(),primaryData={},results=[],eligible=entries.filter(e=>matchingInstrument(e,sheet));
      let reusable=true;
      if(!cancelled)setState(s=>s.key===key?{...s,refreshing:true}:{key,status:'loading',results:[],progress:0,total:eligible.length});
      let index=0;
      async function worker(){
        while(index<entries.length&&!cancelled&&!document.hidden){
          const entry=entries[index++],instrument=matchingInstrument(entry,sheet),symbol=quoteKey(entry),frame=interval==='source'?LEVEL_FRAMES[instrument?.timeframe]:interval;
          const sourceDate=instrument?.sourceDate||sheet.date;
          let data;
          if(instrument&&frame){
            try{
              data=await marketRead('/api/market/setup?'+new URLSearchParams({symbol,interval:frame,from:sourceDate}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
              if(data.symbol!==symbol||data.timeframe!==frame||data.from!==sourceDate)throw Error();
            }catch{data={status:'unavailable',timeframe:frame};}
            if(data.status!=='ok')reusable=false;
          }
          if (frame === '2m' && ['SPY','QQQ'].includes(symbol) && data) {
            primaryData[symbol] = data;
            if (!cancelled) setState(s=>s.key===key?{...s,primaryData:{...s.primaryData,[symbol]:data}}:s);
          }
          results.push({...evaluateRetest(instrument,sourceDate,data,Date.now(),{rules}),entry,key:symbol});
          if(!cancelled&&results.length%3===0)setState(s=>s.key===key?{...s,progress:results.filter(r=>r.stage!=='no-levels').length}:s);
        }
      }
      await Promise.all([worker(),worker(),worker()]);
      complete=!cancelled&&!document.hidden&&results.length===entries.length;
      if(complete){
        const result={key,status:'ready',results,primaryData,updatedAt:new Date().toISOString(),total:eligible.length,progress:eligible.length,refreshing:false};
        setState(result);
        if(reusable&&cycle.current===pending&&session&&session===sessionToken())cycle.current={key,session,started,result};
      }
      busy=false;
    }
    const stop=visiblePoll(refresh,60000,()=>complete,resume?prior.started:undefined);
    return()=>{cancelled=true;controller.abort();stop();};
  },[key,active,ready]);
  const current=profile.error?{status:'unavailable',results:[]}:state.key===key?state:{status:'loading',results:[]},stocks=current.results.filter(r=>stockEntry(r.entry));
  return {...current,profile,top:topRetest(stocks),stocks,byKey:Object.fromEntries(current.results.map(r=>[r.key,r])),eligible:stocks.filter(r=>r.stage!=='no-levels').length};
}
