import {QuoteTick} from './QuoteTick';
import {useMemo,useState} from 'react';
import {PushPin,X} from '@phosphor-icons/react';
import {chainClock,contractLabel,quoteState} from './data/option-chain.mjs';
import {validDay} from './data/calendar.mjs';
import {readView,writeView} from './useDeskView';

const storageKey='trading-desk.pins.v1';
const limit=8;
export function usePins(listings,now){
  const [saved,setSaved]=useState(()=>readView(storageKey));
  // The two exchange cutoffs are minute-aligned regardless of pin count.
  const minute=Math.floor(now/60000);
  const cutoff=useMemo(()=>saved?.length?{
    fund:chainClock(minute*60000,'QQQ').first,stock:chainClock(minute*60000,'stock').first
  }:null,[minute,!!saved?.length]);
  const pins=(Array.isArray(saved)?saved:[]).slice(0,limit).filter(p=>
    p&&typeof p.key==='string'&&p.key.length<=128&&p.symbol&&listings.get(p.marketKey)?.symbol===p.symbol&&
    validDay(p.expiry)&&p.expiry>=(['SPY','QQQ'].includes(p.symbol)?cutoff.fund:cutoff.stock)&&['C','P'].includes(p.right)&&
    Number.isFinite(p.strike)&&p.strike>0&&p.strike<100000);
  function toggle({key,symbol,listing,expiry,right,strike}){
    const next=pins.some(p=>p.key===key)?pins.filter(p=>p.key!==key):
      [...pins,{key,symbol,marketKey:listing||symbol,expiry,right,strike}].slice(0,limit);
    setSaved(next);writeView(storageKey,next);
  }
  return {pins,toggle};
}
export function PinButton({pins,toggle,leg}){
  const pinned=pins.some(p=>p.key===leg.key),full=!pinned&&pins.length>=limit;
  return <button className="button secondary" disabled={full} onClick={()=>toggle(leg)} aria-pressed={pinned}>
    <PushPin size={17} weight={pinned?'fill':'regular'}/>{pinned?'Unpin':full?'8 pins full':'Pin contract'}
  </button>;
}
export function PinBar({pins,toggle,rows,clock,now,open}){
  if(!pins.length)return null;
  return <section className="oc-pins" aria-label="Pinned contracts">
    {pins.map(p=>{
      const leg=rows.find(row=>row.key===p.key),label=contractLabel(p);
      const status=leg?quoteState(leg,clock,now):'Outside window';
      return <div key={p.key}>
        <button onClick={()=>open(p)} aria-label={'View pinned '+label+' '+p.expiry}>
          <strong>{label}</strong> <small>{p.expiry}</small>
          <span>{status==='Live'?<>Bid <QuoteTick value={leg.bid} at={leg.bidAt}>{leg.bid.toFixed(2)}</QuoteTick> · Ask <QuoteTick value={leg.ask} at={leg.askAt}>{leg.ask.toFixed(2)}</QuoteTick></>:status}</span>
        </button>
        <button onClick={()=>toggle(p)} aria-label={'Unpin '+label+' '+p.expiry}><X size={16}/></button>
      </div>;
    })}
  </section>;
}
