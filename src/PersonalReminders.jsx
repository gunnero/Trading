import {useState} from 'react';
import {useOptions} from './useOptionChain';
import {personalReminders} from './data/personal-reminders.mjs';

export function PersonalReminders({item,checks,setup,basis,day,live,verified,mini}){
  const [dismissed,hide]=useState('');
  const profile=useOptions(verified?'journal-patterns?key='+encodeURIComponent(item.key):null,day,60000);
  const warnings=live?personalReminders(profile,checks,setup,day,basis):[];
  const key=JSON.stringify([day,setup.breakAt,warnings]);
  if(!warnings.length||dismissed===key)return null;
  return <div className="at-reminder">
    <strong role="status">Journal reminder · {warnings[0].message}</strong>
    {!mini&&<details>
      <summary>Why this appeared</summary>
      {warnings.map((w,i)=><p key={i}>{w.firm} · {w.account} · {w.side} {item.symbol} {item.right==='C'?'calls':'puts'}<br/>
        {w.message} · {['break','retest','ema','vwap'].includes(w.check)?'Missed '+w.check.toUpperCase()+' check':w.check+' tag'} on {w.count} prior days.</p>)}
      <small>Explicit reviews and tags on closed trades entered over the prior 30 calendar days. One count per New York session. Current checks use the 2m setup.</small>
      <button className="text-button" onClick={()=>hide(key)}>Dismiss for this setup</button>
    </details>}
  </div>;
}
