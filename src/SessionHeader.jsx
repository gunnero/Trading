import {sessionProgress} from './data/session-progress.mjs';
import {nextHighImpact} from './data/calendar.mjs';
import {marketSession} from './data/market-session.mjs';
import {quotePrice,quoteTone} from './data/quotes.mjs';
import {useDisplayTime} from './DisplayTime';
import './session-header.css';

export function SessionHeader({quotes,briefing,openHours,openCalendar,openChart}){
  const {zoneLabel,clockStamp}=useDisplayTime();
  const {calendar,now}=briefing;
  const session=marketSession(now);
  const event=nextHighImpact(calendar.data?.events,now);
  const timing=stamp=>clockStamp(stamp)+' '+zoneLabel;
  return <section className="session-header" aria-label="Session summary">
    <button type="button" onClick={openHours}>
      <strong>{session.transition?.label||session.label}</strong>
      <small>{session.transition?timing(session.transition.at):session.detail}</small>
    </button>
    {['SPY','QQQ'].map(symbol=>{
      const result=quotes[symbol],q=result?.quote;
      const age=Date.now()-Date.parse(q?.observedAt);
      const state=result?.status!=='ok'||q?.live&&age>30000?'Cached':q?.live?'Live':'May be delayed';
      return <button key={symbol} type="button" onClick={()=>openChart(symbol)} aria-label={'Inspect '+symbol+' quote'} id={'session-quote-'+symbol} aria-labelledby={'session-quote-'+symbol+' session-price-'+symbol+' session-source-'+symbol}>
        <strong id={'session-price-'+symbol}>{symbol} {quotePrice(q)} {Number.isFinite(q?.changePercent)&&<span className={quoteTone(q)}>
          {q.changePercent>0?'+':''}{q.changePercent.toFixed(2)}%</span>}</strong>
        <small id={'session-source-'+symbol}>{q?[q.provider,state,Number.isFinite(age)&&timing(q.observedAt)].filter(Boolean).join(' · '):'Quote unavailable'}</small>
      </button>;
    })}
    <button type="button" onClick={openCalendar}>
      <strong>{event?.title||(calendar.status==='loading'?'Checking calendar…':!calendar.data?'Calendar unavailable':'No high-impact release listed')}</strong>
      <small>{[event&&timing(event.date),calendar.source?.name,calendar.status==='stale'&&'Cached',
        calendar.data?.partialCoverage&&'Partial coverage',event?.status==='estimated'&&'Estimated'].filter(Boolean).join(' · ')||'Upcoming U.S. events'}</small>
    </button>
    <Timeline session={session}/>
  </section>;
}

function Timeline({session}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const data=sessionProgress(session);
  if(!data)return null;
  const {milestones,active,percent}=data;
  return <div className="session-timeline">
    <progress value={percent} max="100" aria-label="Session progress" aria-valuetext={milestones[active][0]+' · '+Math.round(percent)+'%'}/>
    <ol aria-label={'Scheduled trading phases in '+zoneLabel}>
      {milestones.map(([label,at],i)=><li key={label} aria-current={active===i?'step':undefined}>
        {label} <time dateTime={new Date(at).toISOString()}>{clockTime(at)}</time>
      </li>)}
    </ol>
  </div>;
}
