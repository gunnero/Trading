import {useState,useEffect} from 'react';
import {Bell,X} from '@phosphor-icons/react';
import {useZoneRoles} from './ZoneRoles';
import {useDisplayTime} from './DisplayTime';
import {useMarketQuotes} from './useMarketData';
import {chainClock} from './data/option-chain.mjs';
import {optionListings} from './data/option-listings.mjs';
import {nearestAlert} from './data/level-alerts.mjs';
import {formatPrice,zoneName,zoneText} from './data/market';
import {readView,writeView} from './useDeskView';

const key='trading-desk.level-alerts.v1',none=[];
export function useLevelAlerts(){
  const [enabled,set]=useState(()=>readView(key)===true);
  useEffect(()=>{
    const sync=e=>{if(!e.key||e.key===key)set(readView(key)===true);};
    window.addEventListener('storage',sync);window.addEventListener('desk:level-rules',sync);
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('desk:level-rules',sync);};
  },[]);
  const button=<button className="text-button feed-sound" aria-label="Level alerts" aria-pressed={enabled}
    title="Notify within 0.10% of current supply or demand on Overview and Options Chain" onClick={()=>{
      writeView(key,!enabled);set(!enabled);window.dispatchEvent(new Event('desk:level-rules'));
    }}><Bell size={16}/>Level alerts · {enabled?'On':'Off'}</button>;
  return {enabled,button};
}

function Match({id,instrument,day,reading,now,existing}){
  const local=useZoneRoles(instrument,day,id,!existing);
  const roles=existing||local;
  const {clockTime,zoneLabel}=useDisplayTime();
  const [dismissed,dismiss]=useState('');
  const item=roles.status==='ok'&&nearestAlert(roles.instrument,day,reading,now);
  if(!item)return null;
  const {zone,quote,distance}=item;
  const identity=[zone.type,zone.low,zone.high,distance===0].join('/');
  if(dismissed===identity)return null;
  return <div role="status">
    <div><strong>{instrument.symbol} · {zoneName(zone.type)} {zoneText(zone)}</strong>
      <p>{distance?(distance*100).toFixed(3)+'% away':'Inside zone'} · {formatPrice(quote.price)} · IBKR {clockTime(quote.observedAt,true)} {zoneLabel}</p></div>
    <button aria-label={'Dismiss '+instrument.symbol+' level alert'} onClick={()=>dismiss(identity)}><X size={16}/></button>
  </div>;
}
export function LevelAlerts({sheet,watchlist,quotes,options,roles}){
  const now=Date.now(),{today,open}=chainClock(now,'stock');
  const list=[...optionListings(watchlist)].filter(([,entry])=>{
    const instrument=sheet.instruments[entry.symbol];
    return instrument&&!instrument.futures&&(instrument.sourceDate||sheet.date)===today;
  });
  const extra=useMarketQuotes(none,false,list.map(([id])=>id),options&&open,false,{view:'overview'});
  if(!open||document.hidden)return null;
  const source=options?extra:quotes;
  return <aside className="level-notices" aria-label="Nearby levels">
    {list.map(([id,entry])=>{
      const instrument=sheet.instruments[entry.symbol],reading=source[id];
      if(!nearestAlert(instrument,today,reading,now))return null;
      return <Match key={today+id} id={id} day={today} instrument={instrument} reading={reading}
        now={now} existing={!options&&roles[id]}/>;
    })}
  </aside>;
}
