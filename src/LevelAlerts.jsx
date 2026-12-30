import {createContext,useContext,useState,useEffect,useLayoutEffect} from "react";
import {Bell,X} from '@phosphor-icons/react';
import {useZoneRoles} from './ZoneRoles';
import {useDisplayTime} from './DisplayTime';
import {useMarketQuotes} from './useMarketData';
import {chainClock} from './data/option-chain.mjs';
import {optionListings} from './data/option-listings.mjs';
import {nearestAlert} from './data/level-alerts.mjs';
import {formatPrice,zoneName,zoneText} from './data/market';
import {readView,writeView,useDailyView} from './useDeskView';

const key='trading-desk.level-alerts.v1',none=[];
export function useLevelAlerts(){
  const [enabled,set]=useState(()=>readView(key)===true);
  useEffect(()=>{
    const sync=e=>{if(!e.key||e.key===key)set(readView(key)===true);};
    window.addEventListener('storage',sync);window.addEventListener('desk:level-rules',sync);
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('desk:level-rules',sync);};
  },[]);
  const button=<button className="text-button feed-sound" aria-pressed={enabled}
    title="Show nearby supply and demand within 0.10% in Notification center" onClick={()=>{
      writeView(key,!enabled);set(!enabled);window.dispatchEvent(new Event('desk:level-rules'));
    }}><Bell size={16}/>Level alerts · {enabled?'On':'Off'}</button>;
  return {enabled,button};
}

const Nearby=createContext(null);

// Subscribe only while a quote qualifies. Dismissals live above these short-lived
// subscriptions, so a quote gap or a move across the edge cannot reset them.
function ConfirmRole({id,instrument,day,update}){
  const roles=useZoneRoles(instrument,day,id);
  const confirmed=roles.status==='ok'?roles.instrument:null;
  useLayoutEffect(()=>{
    if(!confirmed)return;
    update(previous=>new Map(previous).set(id,{instrument,confirmed}));
    return ()=>update(previous=>{
      const next=new Map(previous);
      next.delete(id);
      return next;
    });
  },[id,instrument,confirmed,update]);
  return null;
}

export function LevelAlerts({enabled,sheet,watchlist,quotes,options,roles,children}){
  const now=Date.now(),{today,open}=chainClock(now,'stock');
  const [saved,save]=useDailyView('trading-desk.hidden-levels.v1',today);
  const hidden=new Set(Array.isArray(saved)?saved:none);
  const [confirmed,update]=useState(()=>new Map());
  const list=enabled&&open?[...optionListings(watchlist)].filter(([id,entry])=>{
    const instrument=sheet.instruments[entry.symbol];
    return !hidden.has(id)&&instrument&&!instrument.futures&&(instrument.sourceDate||sheet.date)===today;
  }):none;
  const extra=useMarketQuotes(none,false,list.map(([id])=>id),enabled&&options&&open,false,{view:'overview'});
  const source=options?extra:quotes;
  const subscriptions=[],items=[];
  for(const [id,entry] of list){
    const instrument=sheet.instruments[entry.symbol],reading=source[id];
    if(document.hidden||!nearestAlert(instrument,today,reading,now))continue;
    const existing=!options&&roles[id];
    if(!existing)subscriptions.push(<ConfirmRole key={today+id} id={id} instrument={instrument} day={today} update={update}/>);
    const local=confirmed.get(id);
    const current=existing?(existing.status==='ok'&&existing.instrument):local?.instrument===instrument&&local.confirmed;
    const match=current&&nearestAlert(current,today,reading,now);
    if(match)items.push({id,symbol:entry.symbol,...match});
  }
  const value=enabled?{open,items,hidden,save}:null;
  return <Nearby.Provider value={value}>{subscriptions}{children}</Nearby.Provider>;
}

export function InboxButton({warning,onClick,losses,flowCount=0}){
  const count=useContext(Nearby)?.items.length||0;
  const description=[warning,flowCount&&('Flow alerts: '+flowCount),count&&('Nearby levels: '+count),losses&&('Setup invalidations: '+losses)].filter(Boolean).join('. ');
  return <button className="icon-button desk-inbox-button" data-warning={!!warning}
    aria-description={description||undefined} title={description||'Notification center'} aria-label="Notification center" onClick={onClick}>
    <Bell size={20}/>
    {!!(count||losses||flowCount)&&<b className="level-badge" aria-hidden="true">{count+losses+flowCount>99?'99+':count+losses+flowCount}</b>}
  </button>;
}

export function NearbyLevels(){
  const nearby=useContext(Nearby);
  const {clockTime,zoneLabel}=useDisplayTime();
  if(!nearby)return null;
  const {items,hidden,save,open}=nearby;
  return <details className="nearby-levels">
    <summary>Nearby levels · {items.length}{hidden.size>0&&' · '+hidden.size+' hidden'}</summary>
    <p>Live IBKR quotes within 0.10% of supply or demand. Hide a ticker for the rest of today’s U.S. session on this browser.</p>
    {items.length===0&&<p>{open?'No matching live readings right now.':'The regular stock session is closed.'}</p>}
    {items.length>0&&<button className="text-button" onClick={()=>save([...hidden,...items.map(item=>item.id)])}>Hide all shown today</button>}
    {hidden.size>0&&<button className="text-button" onClick={()=>save([])}>Restore hidden tickers</button>}
    <ul>{items.map(({id,symbol,zone,quote,distance})=><li key={id}>
      <div><strong>{symbol} · {zoneName(zone.type)} {zoneText(zone)}</strong>
        <p>{distance?(distance*100).toFixed(3)+'% away':'Inside zone'} · {formatPrice(quote.price)} · IBKR {clockTime(quote.observedAt,true)} {zoneLabel}</p></div>
      <button className="text-button" aria-label={'Hide '+symbol+' level alerts today'} onClick={()=>save([...hidden,id])}>
        <X size={15}/>Hide today
      </button>
    </li>)}</ul>
  </details>;
}
