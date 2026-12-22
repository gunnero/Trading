import {OptionRisk} from './OptionRisk';
import {marketDay} from './data/calendar.mjs';
import {visiblePoll} from './visiblePoll';
import {useEffect,useState} from 'react';
import {dailyRisk,ruleLimits,reminders} from './data/day-recap.mjs';
import {money} from './data/journal.mjs';
import {readView,writeView} from './useDeskView';

const storageKey='trading-desk.risk-limits.v1';
export default function DailyRisk({groups,ibkr,day}){
  const [limits,setLimits]=useState(()=>ruleLimits(readView(storageKey)));
  const [loss,setLoss]=useState(String(limits.loss??'')),[closes,setCloses]=useState(String(limits.closes??''));
  const [entries,setEntries]=useState(String(limits.entries??''));
  const [streak,setStreak]=useState(String(limits.streak??''));
  const [cooldown,setCooldown]=useState(String(limits.cooldown??''));
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    return visiblePoll(()=>tick(Date.now()),5000);
  },[]);
  const [message,setMessage]=useState('');
  function save(next){
    writeView(storageKey,next);
    setLimits(next);
    window.dispatchEvent(new CustomEvent('desk-risk-change',{detail:next}));
    setMessage(JSON.stringify(readView(storageKey))===JSON.stringify(next)?
      Object.values(next).some(Boolean)?'Saved in this browser.':'Limits cleared.':'Storage unavailable. Changes apply only while this view is open.');
  }
  return <section className="dr-risk">
    <h3>Daily risk</h3>
    <p>Recorded USD options only. Excludes open P/L. These reminders cannot block orders. Reopen Day recap to refresh records.</p>
    <form onSubmit={e=>{e.preventDefault();save(ruleLimits({loss:Number(loss),closes:Number(closes),entries:Number(entries),streak:Number(streak),cooldown:Number(cooldown)}));}}
      onChange={()=>setMessage('Unsaved changes')}>
      <div className="dr-controls">
        <label>Daily loss limit (USD)<input type="number" min="0.01" max="1000000000" step="0.01" placeholder="Off" value={loss} onChange={e=>setLoss(e.target.value)}/></label>
        <label>Maximum closes<input type="number" min="1" max="100000" step="1" placeholder="Off" value={closes} onChange={e=>setCloses(e.target.value)}/></label>
        <label>Maximum entries<input type="number" min="1" max="100000" step="1" placeholder="Off" value={entries} onChange={e=>setEntries(e.target.value)}/></label>
        <label>Consecutive losses<input type="number" min="1" max="100000" step="1" placeholder="Off" value={streak} onChange={e=>setStreak(e.target.value)}/></label>
        <label>Cooldown after loss (min)<input type="number" min="1" max="1440" step="1" placeholder="Off" value={cooldown} onChange={e=>setCooldown(e.target.value)}/></label>
        <button className="button primary" >Save limits</button>
        <button type="button" className="button secondary" onClick={()=>{setLoss('');setCloses('');setEntries('');setStreak('');setCooldown('');save(ruleLimits(null));}}>Clear</button>
      </div>
      <small role="status">{message}</small>
    </form>
    {day===marketDay(now)&&<OptionRisk limit={limits.loss}/>}
    <p>Current limits apply separately to each source and account, including on past dates. Loss is measured from zero at the start of the day.</p>
    <p>Entries include open trades. Split records with the same entry execution count once. Exits at the same time count as one net result for streaks. Cooldowns start at the recorded loss and reset at New York midnight. Broker sync can lag.</p>
    {groups.map(({key,source,firm,account,stats:s})=>{
      const {hit,distance,low,closeLimit}=dailyRisk(s,limits);
      const {entryLimit,streakLimit,minutes}=reminders(s,limits,now);
      return <article key={key}>
        <div className="dr-line"><strong>{firm} · {account}</strong><span>{source}</span></div>
        <div className="dr-numbers">
          <div><small>{s.closed&&s.net===null?'Gross P/L':'Net P/L'}</small><b>{s.closed?money(s.net??s.gross):'—'}</b></div>
          <div><small>Lowest net P/L</small><b>{money(low)}</b></div>
          <div><small>Closed trades</small><b>{s.closed}{limits.closes?' / '+limits.closes:''}</b></div>
        </div>
        <div className="dr-line">
          <span>Entries · {s.entries}{limits.entries?' / '+limits.entries:''}</span>
          <span>Consecutive losses · {s.streak??'—'}{limits.streak?' / '+limits.streak:''}</span>
        </div>
        {entryLimit&&<p className="amber">Maximum entries reached.</p>}
        {streakLimit&&<p className="amber">Consecutive loss limit reached.</p>}
        {minutes>0&&<p className="amber">Cooldown · {minutes} min remaining.</p>}
        {!s.closed?<small>No recorded exits.</small>:s.net===null?<p className="amber">Fees missing on {s.missingFees} closes. Loss, streak and cooldown status unknown.</p>:limits.loss&&<>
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
    {!groups.length&&<p>{ibkr===null?'Loading IBKR journal…':'No trades found in available records for this date.'}</p>}
  </section>;
}
