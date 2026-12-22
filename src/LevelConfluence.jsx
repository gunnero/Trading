import {useMemo,useState} from 'react';
import {useLevelArchive} from './useLevelArchive';
import {archivedFrames,currentOverlaps} from './data/level-confluence.mjs';
import {zoneName,zoneText} from './data/market';
import {useDisplayTime} from './DisplayTime';

function Compare({item,day}){
  const archive=useLevelArchive(day+'T16:00:00Z',item);
  const {clockStamp,zoneLabel}=useDisplayTime();
  const available=useMemo(()=>archivedFrames(item,day,archive),[item,day,archive]);
  const [text,edit]=useState(''),[chosen,choose]=useState([]);
  let results,error;
  try{
    if(text.trim()||chosen.length)results=currentOverlaps(item,day,text,available.filter(frame=>chosen.includes(frame.timeframe)));
  }catch(e){error=e.message;}
  return <>
    <p>Compare original {item.timeframe} zones from {day}. Other frames are references for this view only. The active sheet, roles and scans stay unchanged.</p>
    {available.length>0&&<p>Earlier same-day imports may have been corrected. Select a frame to include it.</p>}
    {available.map(frame=><label key={frame.timeframe}>
      <input type="checkbox" checked={chosen.includes(frame.timeframe)}
        onChange={e=>choose(e.target.checked?[...chosen,frame.timeframe]:chosen.filter(value=>value!==frame.timeframe))}/>
      {frame.timeframe} · {frame.zones.length} zones · {clockStamp(frame.saved)} {zoneLabel}
    </label>)}
    <label>Paste alternate levels for {item.symbol}
      <textarea rows={3} value={text} maxLength={12000} onChange={e=>edit(e.target.value)}
        placeholder={'LVLS '+day+'\n'+item.symbol+'|timeframe|'+(item.futures?'FUT|':'')+'S high-low|D high-low'}/>
    </label>
    <small>Start with LVLS {day}. Add one row per other timeframe, such as 30min, 1h, 4h or daily.</small>
    {error&&<p role="alert">{error}</p>}
    {results&&<section className="level-proximity">
      <p role="status">{results.length?results.length+' overlapping zone pairs'+(results.length>32?' · highest 32 shown':''):'No overlapping zones.'}</p>
      {results.slice(0,32).map((range,i)=><div key={i}>
        <strong>{range.low===range.high?'Touch at '+range.low:zoneText(range)}</strong>
        <span>{range.first} {zoneName(range.selected)} · {range.second} {zoneName(range.comparison)}</span>
      </div>)}
    </section>}
  </>;
}
export function LevelConfluence({item,day}){
  const [open,setOpen]=useState(false);
  return <details className="level-confluence" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Compare timeframes · {item.symbol}</summary>
    {open&&(item.sourceDate!==day?<p>These levels were carried from {item.sourceDate}. Import same-day zones before comparison.</p>:<Compare item={item} day={day}/>)}
  </details>;
}
