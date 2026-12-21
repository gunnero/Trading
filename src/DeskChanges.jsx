import {readSession,saveSession} from './desk-session';
import {useState} from 'react';
import {useOptions} from './useOptionChain';
import {readView} from './useDeskView';
import {useMarketQuotes} from './useMarketData';
import {useDisplayTime} from './DisplayTime';
import {changesSnapshot,changesSince} from './data/desk-changes.mjs';
import {Modal} from './DeskModal';

const empty=[];
export function useChanges(sheet,pins,visible){
  const quotes=useMarketQuotes(empty,false,['QQQ','SPY'],visible,false,{view:'overview'});
  const stored=readView('trading-desk.pins.v1');
  const saved=Array.isArray(stored)?stored.filter(p=>p?.symbol&&p.key&&p.expiry).slice(0,8):[];
  const query=new URLSearchParams(saved.map(p=>['key',p.key]));
  const feed=useOptions(!pins&&visible&&saved.length?'pins?'+query:null,0,3000);
  const watched=pins||saved.map(p=>({...p,...feed.pins?.find(x=>x.key===p.key)}));
  const [baselines,save]=useState(new Map());
  return {read:()=>changesSnapshot(quotes,sheet,watched,Date.now()),before:id=>baselines.get(id),
    restore:async id=>{
      const snapshot=await readSession('baseline.'+id);
      if(snapshot)save(prev=>prev.has(id)?prev:new Map(prev).set(id,snapshot));
    },
    remember:(id,snapshot)=>{
      save(prev=>new Map(prev).set(id,snapshot));
      void saveSession('baseline.'+id,snapshot);
    }};
}

export function Changes({changes,id}){
  const [open,setOpen]=useState(false);
  const {clockStamp,zoneLabel}=useDisplayTime();
  const before=changes.before(id);
  return <>
    <button className="text-button" type="button" onClick={()=>setOpen(true)}>What changed?</button>
    {open&&<Modal title="What changed?" subtitle={before?'Since '+clockStamp(before.at)+' '+zoneLabel:'No earlier snapshot in this view'} onClose={()=>setOpen(false)}>
      <p>Questions set the comparison point for this chat on this browser during your signed-in session. Price comparisons use matching sessions and feeds. Zone positions compare two readings and cannot confirm candle closes.</p>
      {changesSince(before,changes.read()).map(row=><section className="desk-ai-card" key={row.key}>
        <h2>{row.label}</h2><p>{row.detail}</p>
        {row.price!=null&&<small>{row.provider} · {row.mode} · {clockStamp(row.time)} {zoneLabel}</small>}
      </section>)}
      <div className="modal-footer"><button className="button secondary" onClick={()=>{changes.remember(id,changes.read());setOpen(false);}}>Compare from now</button></div>
    </Modal>}
  </>;
}
