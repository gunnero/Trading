import {useState} from 'react';
import {marketDay} from './data/calendar.mjs';
import {SESSION_CHECKS,saveSessionCheck} from './data/session-review.mjs';
import {lastSession} from './data/session-conditions.mjs';

export function DailyObjectives({workspace,now,review}){
  const [error,set]=useState('');
  const date=marketDay(now);
  const days=workspace.data.sessionReviews?.days||[];
  const checks=days.find(row=>row.date===date)?.checks||[];
  const previous=lastSession(Date.parse(date+'T00:00:00Z'))?.day;
  const focus=days.find(row=>row.date===previous)?.nextSession;
  function toggle(key,checked){
    try{
      workspace.update(current=>({...current,sessionReviews:saveSessionCheck(current.sessionReviews,date,key,checked)}));
      set('');
    }catch(e){set(e.message);}
  }
  return <details className="cross-market">
    <summary><strong>Daily objectives</strong> · {checks.length} of {SESSION_CHECKS.length} completed</summary>
    {focus&&<div className="goal-focus"><strong>Focus from {previous}</strong><p>{focus}</p></div>}
    <p>{date} · New York date · Your Session review checklist across all accounts</p>
    <div className="goal-list">
      {SESSION_CHECKS.map(([key,title])=><label key={key}>
        <input type="checkbox" checked={checks.includes(key)} onChange={e=>toggle(key,e.target.checked)}/>{title}
      </label>)}
      <button className="text-button" onClick={()=>review(date)}>Open today’s review</button>
    </div>
    {error&&<p role="alert">{error}</p>}
  </details>;
}
