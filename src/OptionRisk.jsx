import {useState} from 'react';
import {useOptions} from './useOptionChain';
import {useDisplayTime} from './DisplayTime';
import {marketDay} from './data/calendar.mjs';
import {contractLabel} from './data/option-chain.mjs';
import {money} from './data/journal.mjs';

export function OptionRisk({limit,revision=0}){
  const [basket,select]=useState(null),[choice,choose]=useState('');
  const {journalStamp,zoneLabel}=useDisplayTime();
  const report=useOptions('plans?risk=1',revision,30000);
  const now=Date.now();
  if(!Array.isArray(report.open)||!Array.isArray(report.accounts)||report.day!==marketDay(now))
    return <p role="status">{report.status==='loading'?'Checking open exposure…':'Current exposure unavailable.'}</p>;
  const sync=new Date(report.lastSync||'').getTime();
  const fresh=Number.isFinite(sync)&&now-sync<=1800000&&sync<=now+1000&&marketDay(sync)===report.day;
  const account=report.accounts.find(g=>g.account===choice)||report.accounts[0];
  const include=account&&basket?.account===account.account?basket.ids:[];
  const selected=report.open.filter(p=>include.includes(p.id));
  const planned=selected.reduce((total,p)=>total+p.risk,0);
  const distance=report.coverage?.complete===true&&fresh&&limit>0&&account&&Number.isFinite(account.net)?limit+account.net:null;
  const remaining=distance!==null&&!account.short&&!account.excluded&&!report.unmatched?
    distance-account.premium-planned:null;
  return <section className="option-risk">
    <h3>Open exposure &amp; saved plans</h3>
    <p>IBKR Flex · {Number.isFinite(sync)?journalStamp(sync)+' '+zoneLabel:'No sync recorded'}{!fresh&&' · Refresh required for remaining risk'}</p>
    {report.coverage?.complete!==true&&<p className="amber">Remaining risk unavailable. {report.coverage?.unmatched||report.coverage?.withheld?
      'Review '+report.coverage.unmatched+' unmatched closes and '+report.coverage.withheld+' withheld contracts in the IBKR journal.':
      'Check the IBKR connection and the latest sync.'}</p>}
    {account?<>
      <label>Scenario account <select value={account.account} onChange={e=>{choose(e.target.value);select(null);}}>
        {report.accounts.map(g=><option key={g.account}>{g.account}</option>)}
      </select></label>
      <p>Recorded closes {account.closes} · Net {money(account.net)} · Daily loss limit {money(limit??null)} · Distance {money(distance)}</p>
      <p>Long {account.long} · Entry premium {money(account.premium)} · Short {account.short} · Excluded lots {account.excluded}</p>
    </>:<p>No recorded open lots or closes today.</p>}
    <details>
      <summary>Unallocated plans · {report.open.length} · Selected stop risk {money(planned)}</summary>
      <p>Select plans to model against one account. Only explicitly linked fills reduce saved quantities. Check for unlinked fills before including plans.</p>
      {report.open.map(p=><div key={p.id}><label>
        <input type="checkbox" disabled={!account} checked={include.includes(p.id)}
          onChange={e=>select({account:account.account,ids:e.target.checked?[...include,p.id]:include.filter(id=>id!==p.id)})}/>
        {contractLabel(p)} · {p.expiry} · {p.side} × {p.quantity} · Stop risk {money(p.risk)}
      </label></div>)}
    </details>
    {!!report.unmatched&&<p className="amber">Review {report.unmatched} unresolved fill links before estimating remaining risk.</p>}
    {account&&<p><b className={remaining<0?'red':''}>After long premium and selected stops {money(remaining)}</b></p>}
    <small>Scenario in USD subtracts full open long entry premiums and selected plan stop risk from the distance to the daily loss limit. Excludes open fees and slippage. Stops can fill at different prices. Short exposure, excluded lots, missing fees on closes or old data prevent a combined estimate. Flex records can lag.</small>
  </section>;
}
