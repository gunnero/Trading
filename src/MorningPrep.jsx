import {Modal} from './DeskModal';
import {useDisplayTime} from './DisplayTime';
import {useIbkrLiveStatus,ibkrLiveHealth} from './IbkrLiveConnection';
import {eventDay} from './data/calendar.mjs';
import {morningSession,premarketChange} from './data/morning-prep.mjs';
import {zoneName,zoneText,formatPrice} from './data/market';
import './day-recap.css';

export function MorningPrep({roles,quotes,calendar,now,onClose}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const session=morningSession(now);
  const connection=useIbkrLiveStatus();
  const health=ibkrLiveHealth(connection||{});
  const events=(calendar.data?.events||[]).filter(e=>e.status!=='cancelled'&&session&&eventDay(e)===session.day&&['High','Medium'].includes(e.impact))
    .sort((a,b)=>(Date.parse(a.date)||Infinity)-(Date.parse(b.date)||Infinity));
  return <Modal wide className="day-recap" title="Morning prep" onClose={onClose}
    subtitle={session?session.day+' · New York session · Opens '+clockStamp(session.open)+' '+zoneLabel:'Session schedule unavailable'}>
    <div className="dr-body">
      <section><h3>IBKR · {health.label}</h3><p>{health.message}</p>
        <small>Market feed status covers tracked instruments. Check Feed health for option quotes.</small>
      </section>
      {Object.entries(roles).map(([symbol,sheet])=>{
        const reading=quotes[symbol],q=reading?.quote,move=premarketChange(reading,session,now);
        const zones=sheet.instrument?.zones||[];
        return <section key={symbol}>
          <div className="dr-line"><h3>{symbol} · {q?formatPrice(q.price):'—'}</h3>
            {move?<strong className={move.percent<0?'red':'green'}>{move.percent>0?'+':''}{move.percent.toFixed(2)}% pre-market</strong>:<span>Pre-market move unavailable</span>}</div>
          <p>{q?[q.provider,q.session,reading.status!=='ok'&&'Cached',!q.live&&'May be delayed',q.observedAt&&clockStamp(q.observedAt)+' '+zoneLabel].filter(Boolean).join(' · '):'Waiting for a quote'}</p>
          {move&&<p>Previous close {formatPrice(move.prior.price)} · {move.prior.provider} · {move.prior.sessionDate}</p>}
          <strong>{zones.length?'Levels · '+sheet.date:'No saved levels'}</strong>
          {zones.length>0&&<small className={sheet.date===session?.day?'':'amber'}>{sheet.date===session?.day?'Session sheet':'Different date · reference only'} · {sheet.status==='ok'?'Confirmed roles':sheet.status==='stale'?'Cached roles':'Imported roles'}</small>}
          {['S','D','G'].map(type=>{
            const matches=zones.filter(z=>z.type===type);
            return matches.length?<div className="dr-row" key={type}><b className={type==='S'?'red':type==='D'?'green':'amber'}>{zoneName(type)}</b><div>{matches.map(z=>zoneText(z)).join(' · ')}</div></div>:null;
          })}
        </section>;
      })}
      <section><h3>US releases · High and medium impact</h3>
        <p>{[calendar.source?.name,calendar.status==='stale'&&'Cached',calendar.data?.partialCoverage&&'Partial coverage'].filter(Boolean).join(' · ')}</p>
        {!events.length&&<p>{calendar.data?'None in available coverage':'Schedule unavailable'}</p>}
        {events.map((e,i)=><div className="dr-row" key={i}>
          <div><strong>{e.title}</strong><small>{e.impact}{e.status==='estimated'?' · Estimated':''}</small></div>
          <div>{e.date?clockStamp(e.date)+' '+zoneLabel:e.timeLabel||'Time unavailable'}</div>
        </div>)}
      </section>
    </div>
  </Modal>;
}
