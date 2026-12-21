import {useState} from 'react';
import {dailyRisk,riskLimits} from './data/day-recap.mjs';
import {money} from './data/journal.mjs';
import {readView,writeView} from './useDeskView';

const storageKey='trading-desk.risk-limits.v1';
export default function DailyRisk({groups,ibkr}){
  const [limits,setLimits]=useState(()=>riskLimits(readView(storageKey)));
  const [loss,setLoss]=useState(String(limits.loss??'')),[closes,setCloses]=useState(String(limits.closes??''));
  const [message,setMessage]=useState('');
  function save(next){
    writeView(storageKey,next);
    setLimits(next);
    window.dispatchEvent(new CustomEvent('desk-risk-change',{detail:next}));
    setMessage(JSON.stringify(readView(storageKey))===JSON.stringify(next)?
      next.loss||next.closes?'Saved in this browser.':'Limits cleared.':'Storage unavailable. Changes apply only while this view is open.');
  }
  return <section className="dr-risk">
    <h3>Daily risk</h3>
    <p>Recorded USD options closes only. Excludes open P/L. These reminders cannot block orders. Reopen Day recap to refresh records.</p>
    <form onSubmit={e=>{e.preventDefault();save(riskLimits({loss:Number(loss),closes:Number(closes)}));}}
      onChange={()=>setMessage('Unsaved changes')}>
      <div className="dr-controls">
        <label>Daily loss limit (USD)<input type="number" min="0.01" max="1000000000" step="0.01" placeholder="Off" value={loss} onChange={e=>setLoss(e.target.value)}/></label>
        <label>Maximum closes<input type="number" min="1" max="100000" step="1" placeholder="Off" value={closes} onChange={e=>setCloses(e.target.value)}/></label>
        <button className="button primary">Save limits</button>
        <button type="button" className="button secondary" onClick={()=>{setLoss('');setCloses('');save(riskLimits(null));}}>Clear</button>
      </div>
      <small role="status">{message}</small>
    </form>
    <p>Current limits apply separately to each source and account, including on past dates. Loss is measured from zero at the start of the day.</p>
    {groups.map(({key,source,firm,account,stats:s})=>{
      const {hit,distance,low,closeLimit}=dailyRisk(s,limits);
      return <article key={key}>
        <div className="dr-line"><strong>{firm} · {account}</strong><span>{source}</span></div>
        <div className="dr-numbers">
          <div><small>{s.net===null?'Gross P/L':'Net P/L'}</small><b>{money(s.net??s.gross)}</b></div>
          <div><small>Lowest net P/L</small><b>{money(low)}</b></div>
          <div><small>Closed trades</small><b>{s.closed}{limits.closes?' / '+limits.closes:''}</b></div>
        </div>
        {s.net===null?<p className="amber">Fees missing on {s.missingFees} closes. Loss limit status unknown.</p>:limits.loss&&<>
          <div className="dr-line">
            <strong className={hit?'red':''}>{hit?'Loss limit reached':'Below loss limit'}</strong>
            <span>{money(Math.abs(distance))} {distance<0?'past':'to'} −{money(limits.loss)}</span>
          </div>
          <progress aria-label="Largest recorded loss relative to daily limit" max={limits.loss} value={Math.min(-low,limits.loss)}/>
          <small>Largest loss from day start · {money(-low||0)} of {money(limits.loss)}{hit&&distance>0?' · Recovered since the limit was reached':''}</small>
        </>}
        {closeLimit&&<p className="amber">Maximum closes reached.</p>}
      </article>;
    })}
    {!groups.length&&<p>{ibkr===null?'Loading IBKR journal…':'No closed trades found in available records for this date.'}</p>}
  </section>;
}
