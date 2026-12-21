import {useEffect,useState} from 'react';
import {levelDistances} from './data/setup-checklist.mjs';
import {zoneText} from './data/market';

export function LevelDistance({roles,stock,now}){
  const [pair,set]=useState([]);
  const {items,reason,at,price}=levelDistances(roles,stock,now,pair.find(p=>p.at<stock?.tradeTime));
  useEffect(()=>{
    if(!at){set([]);return;}
    set(old=>old[0]?.at===at?old:[{at,price},...old.slice(0,1)]);
  },[at,price]);
  return <section className="near-levels" aria-label="Nearest supply and demand">
    {reason?<small>Levels · {reason}</small>:items.map(({type,zone,gap,percent,trend})=>
      <div key={type}>
        <strong className={type==='S'?'red':'green'}>{type==='S'?'Supply':'Demand'}</strong>
        {zone?<><span>{zoneText(zone)}</span>
          <b>${gap.toFixed(2)} · {percent.toFixed(3)}%</b><small>{trend}</small></>:<small>No zone</small>}
      </div>)}
  </section>;
}
