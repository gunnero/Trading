import {useZoneRoles} from './ZoneRoles';
import {useMemo,useState} from 'react';
import {zoneName,zoneText,formatPrice} from './data/market';
import {levelJourney,interactionCounts,replayDay} from './data/level-journey.mjs';
import {useDisplayTime} from './DisplayTime';

function Timeline({instrument,bars}){
  const {marketTime,zoneLabel}=useDisplayTime();
  const [index,choose]=useState(0);
  const zone=instrument.zones[index]||instrument.zones[0];
  const records=useMemo(()=>levelJourney(zone,bars).reverse(),[zone,bars]);
  const counts=interactionCounts(records);
  const complete=bars.every(bar=>Number.isFinite(bar.low)&&Number.isFinite(bar.high)&&bar.low<=bar.close&&bar.close<=bar.high);
  const [limit,more]=useState(30);
  const stamp=seconds=>marketTime(seconds*1000,{year:'numeric'})+' '+zoneLabel;
  return <>
    <select aria-label="Zone history" value={index} onChange={e=>{choose(Number(e.target.value));more(30);}}>
      {instrument.zones.map((item,i)=><option key={i} value={i}>{zoneName(item.type)} · {zoneText(item)}</option>)}
    </select>
    <p>Yahoo Finance · {instrument.timeframe} closed candles from {instrument.sourceDate}. A retest is the first later overlap closing on the breakout side. Strategy filters are separate.</p>
    <div role="group" aria-label="Interaction counts">
      <strong>{counts.breaks} confirmed breaks</strong>
      {complete?<span> · {counts.touches} touches · {counts.rejections} rejections · {counts.retests} retests</span>:
        <span> · Incomplete ranges. Touch and rejection totals unavailable.</span>}
      <p>One touch per overlapping candle. Rejections close back on the same side and include retests. Counts cover supplied candles only.</p>
    </div>
    {!records.length&&<p>No interactions in available history.</p>}
    {records.slice(0,limit).map(event=><div key={event.at} className="level-row">
      <strong>{event.kind==='break'?zoneName(event.role)+' → '+zoneName(event.next):event.kind}</strong>
      <div>{stamp(event.at)} · {formatPrice(event.close)}
        {event.invalidates&&<small>Failed breakout · reversed through the full zone after {stamp(event.invalidates)}</small>}
      </div>
    </div>)}
    {records.length>limit&&<button type="button" className="text-button" onClick={()=>more(limit+30)}>Earlier interactions</button>}
  </>;
}

export function LevelJourney({instrument,roles}){
  const [open,setOpen]=useState(false);
  if(!roles?.bars?.length)return null;
  return <details className="cross-market" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Zone history · {instrument.timeframe}{roles.status==='stale'?' · Cached':''}</summary>
    {open&&<Timeline key={instrument.symbol+instrument.sourceDate} instrument={instrument} bars={roles.bars}/>}
  </details>;
}

function ReplayColumn({item,date,data}){
  const rows=useMemo(()=>replayDay(item,data.bars||[],date),[date,item,data.bars]);
  return <section>
    <strong>{date} · {item.timeframe}</strong>
    <p>Imported {item.sourceDate} · {data.status==='stale'?'Cached':data.status==='ok'?'Yahoo Finance':'History '+data.status}</p>
    {rows?rows.map(({zone,breaks,touches,retests,failures},index)=><div key={index}>
      <b>{zoneName(zone.type)} · {zoneText(zone)}</b>
      <p>{touches} touches · {breaks} breaks · {retests} retests · {failures} failures</p>
    </div>):<p>{data.status==='loading'?'Loading closed candles…':'No matching closed candles available.'}</p>}
  </section>;
}
function ReplayPair({item,old,date,prior,marketKey,current}){
  const first=useZoneRoles(current?null:item,date,marketKey,!current);
  const second=useZoneRoles(old,prior,marketKey);
  return <div className="level-replay-pair">
    <ReplayColumn item={item} date={date} data={current||first}/>
    <ReplayColumn item={old} date={prior} data={second}/>
  </div>;
}
export function LevelReplay(props){
  const [open,toggle]=useState(false);
  return <details className="cross-market" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>Replay both saved sessions</summary>
    <p>Each date uses its original sheet and available closed source candles. Counts can cover partial sessions. Futures contracts can differ from imported references.</p>
    {open&&<ReplayPair {...props}/>}
  </details>;
}
