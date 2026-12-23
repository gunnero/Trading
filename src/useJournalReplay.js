import {useLevelArchive} from './useLevelArchive';
import {useEffect,useMemo,useState} from 'react';
import {addDays} from './data/calendar.mjs';
import {apiFetch} from './auth-client';
import {parseWatchlist} from './data/market';
import {tradeListings,executionMarkers,tradeUsesExtendedHours} from './data/journal-chart.mjs';
import {reviewIdentity,replayDates,tradeLevelContext,reviewTrade} from './data/journal-review.mjs';

function useDatedHistory(symbol,frame,dates,retry,enabled=true,extended=false,exitReview=false){
  const [response,setResponse]=useState(null),key=JSON.stringify([symbol,frame,dates?.from,dates?.to,dates?.day,extended,exitReview]);
  useEffect(()=>{
    if(!symbol||!dates||!enabled)return;
    const controller=new AbortController();let cancelled=false;
    setResponse({key,status:'loading'});
    apiFetch(`/api/market/trade-history?${new URLSearchParams({symbol,interval:frame,from:dates.from,to:dates.to,...(extended&&{session:'extended'}),...(!extended&&frame==='2m'&&{reviewDay:dates.day,...(exitReview&&{exitReview:'1'})})})}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])})
      .then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.message||'History unavailable.');if(!cancelled)setResponse({...data,key});})
      .catch(e=>{if(!cancelled)setResponse({key,status:'unavailable',message:e.name==='TimeoutError'?'The history request timed out. Try again.':e.message});});
    return()=>{cancelled=true;controller.abort();};
  },[key,retry,enabled]);
  return response?.key===key?response:{key,status:'loading'};
}
export function useJournalReplay(trade,workspace,chartVisible){
  const listings=useMemo(()=>trade?tradeListings(trade.symbol,parseWatchlist(workspace.watchText,{allowEmpty:true})):[],[trade?.symbol,workspace.watchText]);
  const [choice,setChoice]=useState(''),[frame,setFrame]=useState('2m'),[retry,setRetry]=useState(0);
  const [sessionChoice,setExtended]=useState(null),extended=sessionChoice??tradeUsesExtendedHours(trade);
  const symbol=listings.length===1?listings[0].id:listings.find(row=>row.id===choice)?.id;
  const dates=useMemo(()=>trade?replayDates(trade):null,[trade?.entryAt,trade?.exitAt]);
  // Split long holds into complete entry and exit windows. Never ask the
  // history endpoint for more than 31 days or fill in the missing interval.
  const split=dates&&dates.to>addDays(dates.day,23);
  const entryDates=split?replayDates({...trade,exitAt:null}):dates;
  const exitDates=split?replayDates({entryAt:trade.exitAt}):null;
  const reviewHistory=useDatedHistory(symbol,'2m',entryDates,retry);
  const exitHistory=useDatedHistory(symbol,'2m',exitDates,retry,!!split,false,true);
  const exitEvidence=exitHistory.evidence?.find(row=>row.identity===reviewIdentity(trade,symbol));
  const alternative=useDatedHistory(symbol,frame,entryDates,retry,chartVisible&&(frame!=='2m'||extended),extended);
  const regularFallback=extended&&frame==='2m'&&alternative.status==='unavailable'&&reviewHistory.candles?.length>0;
  const history=frame==='2m'&&(!extended||regularFallback)?reviewHistory:alternative;
  const archive=useLevelArchive(trade?.entryAt,workspace.levelText);
  const levels=useMemo(()=>trade?tradeLevelContext(trade,workspace,archive):null,[trade?.entryAt,trade?.symbol,workspace.levelText,workspace.levelSourceDates,workspace.levelHistory,archive]);
  const review=useMemo(()=>trade?reviewTrade(trade,symbol?reviewHistory:{status:'unavailable'},levels):null,[trade,reviewHistory,levels,symbol]);
  const candles=useMemo(()=>(history.candles||[]).flatMap((c,i)=>c.sessionDate>=dates?.day&&c.sessionDate<=dates?.to?[{...c,indicators:Object.fromEntries(Object.entries(history.indicators?.series||{}).map(([name,values])=>[name,values[i]??null]))}]:[]),[history,dates]);
  const markers=useMemo(()=>trade?executionMarkers(trade,candles,history.observedThrough??0):[],[trade,candles,history.observedThrough]);
  const evidence=trade&&reviewHistory.evidence?.find(row=>row.identity===reviewIdentity(trade,symbol));
  return {split,exitLoading:split&&!!symbol&&exitHistory.status==='loading',snapshot:evidence?.snapshot,exitSnapshot:exitEvidence?.exitSnapshot||evidence?.exitSnapshot,entryPremium:evidence?.entryPremium,exitPremium:exitEvidence?.exitPremium||evidence?.exitPremium,evidence:evidence?.checks?evidence:null,listings,choice,setChoice,symbol,dates,frame,setFrame,extended,setExtended,regularFallback,refresh:()=>setRetry(n=>n+1),history,reviewHistory,review,levels,candles,markers};
}
