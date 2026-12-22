import {Factory,CaretRight} from '@phosphor-icons/react';
import {useDisplayTime} from './DisplayTime';
import {nextHighImpact} from './data/calendar.mjs';
import {until} from './data/market-session.mjs';

export function ChainCountdown({focused,calendar,now,onOpen}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const events=calendar.data?.events||[];
  const event=nextHighImpact(events,now);
  const others=event?events.filter(e=>e!==event&&e.impact==='High'&&e.status!=='cancelled'&&e.date===event.date).length:0;
  const context=[event&&clockStamp(event.date)+' '+zoneLabel,calendar.source?.name,
    calendar.status==='stale'&&'Cached',calendar.data?.partialCoverage&&'Partial coverage',
    event?.status==='estimated'&&'Estimated',event?.dataStale&&'Verification overdue'].filter(Boolean).join(' · ');
  const empty=calendar.status==='loading'?'Checking schedule…':!calendar.data?'Calendar unavailable':
    calendar.data.partialCoverage?'No timed releases in available dates':'No timed releases in the next 14 days';
  if(focused&&!event&&calendar.data&&!calendar.data.partialCoverage&&calendar.status!=='stale')return null;
  return <button className="oc-event" onClick={onOpen} title="Open upcoming economic calendar">
    <span className="red"><Factory weight="fill" size={17}/> High impact · US</span>
    <strong>{event?event.title:empty}{others>0?' +'+others:''}</strong>
    <small>{context}</small>
    {event&&<b className={Date.parse(event.date)-now<=900000?'amber':''}>In {until(event.date,now)}</b>}
    <CaretRight size={14}/>
  </button>;
}
