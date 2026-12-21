import {useEffect,useState} from 'react';
import {scorecards} from './data/scorecard.mjs';
import {apiFetch} from './auth-client';
import {readView} from './useDeskView';
import {useDisplayTime} from './DisplayTime';

export function Scorecard({day,workspace,ibkr}){
  const [plans,set]=useState(null);
  const {clockTime,journalStamp,zoneLabel}=useDisplayTime();
  useEffect(()=>{
    const life=new AbortController();
    apiFetch('/api/options/plan-checks?'+new URLSearchParams({day}),{signal:AbortSignal.any([life.signal,AbortSignal.timeout(15000)])})
      .then(async response=>{
        const data=await response.json();
        if(!response.ok||data.day!==day||!Array.isArray(data.checks))throw Error();
        if(!life.signal.aborted)set(data.checks);
      }).catch(()=>{if(!life.signal.aborted)set(false);});
    return ()=>life.abort();
  },[day]);
  const cards=scorecards(day,workspace,ibkr?.journal?.trades||[],readView('trading-desk.risk-limits.v1'),plans||[]);
  return <>
    <section>
      <h3>Daily scorecard</h3>
      <p>Each recorded check counts once. Current Daily risk limits apply to this date. Missing checks stay out of the score.</p>
      <details><summary>How checks are counted</summary>
        <p>Entry and close counts are daily totals. Each opening fill counts once. Cooldown, streak and daily loss use earlier same-day closes after fees. Simultaneous closes count together for losses.</p>
        <p>IBKR comparisons require a single earlier saved plan for the same contract and side. Long entries must be at or below plan, exits at or above stop. Shorts reverse those comparisons. Each closed allocation counts separately. Slippage can affect fills. These comparisons cannot confirm intent or stop placement.</p>
      </details>
      <small>{ibkr===null?'Loading IBKR…':!ibkr?'IBKR records unavailable':ibkr.lastSuccess?'IBKR sync · '+journalStamp(ibkr.lastSuccess)+' '+zoneLabel:'IBKR sync time unknown'}</small>
      {plans===false&&<small>Plan comparisons unavailable.</small>}
      {!cards.length&&ibkr!==null&&<p>No recorded entries or exits for this date.</p>}
    </section>
    {cards.map(c=><section key={c.key}>
      <div className="dr-line"><strong>{c.firm} · {c.account}</strong>
        <strong>{c.total?c.passed+' / '+c.total+' checks met':'No scored checks'}</strong></div>
      <p>{c.source} · {c.entries} entries
        {c.source==='IBKR sync'&&(plans?' · '+c.matched+' with one plan · '+c.ambiguous+' ambiguous':plans===null?' · Checking plans…':'')}</p>
      {!c.rows.length&&<small>Set limits in Daily risk to compare recorded activity.</small>}
      {c.rows.map((r,i)=><div className="dr-row" key={i}>
        <div><strong>{r.label}</strong><small>{r.at?clockTime(r.at,true)+' · '+r.symbol+' · ':''}{r.detail}</small></div>
        <div className={r.pass===null?'muted':r.pass?'green':'amber'}>{r.pass===null?'Missing fees':r.pass?'Met':'Outside rule'}</div>
      </div>)}
    </section>)}
  </>;
}
