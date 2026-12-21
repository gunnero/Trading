import {useMemo,useState} from 'react';
import {weeklyReport} from './data/weekly-report.mjs';
import {money} from './data/journal.mjs';

function Week({account,report}){
  const {current,prior,basis,source,account:name,firm}=account;
  const {stats,followed,reviewed,mixed,problems,setups}=current;
  const issueList=[...problems].sort((a,b)=>b[1]-a[1]);
  const total=s=>s.closed?s[basis]:null;
  return <section>
    <div className="dr-line"><h3>{firm} · {name}</h3><span>{source} · USD</span></div>
    <div className="dr-numbers">
      <div><small>Selected week</small><b>{money(total(stats))}</b><small>{stats.closed} closed</small></div>
      <div><small>Previous week</small><b>{money(total(prior.stats))}</b><small>{prior.stats.closed} closed</small></div>
      <div><small>Change</small><b>{stats.closed&&prior.stats.closed?money(stats[basis]-prior.stats[basis]):'—'}</b></div>
    </div>
    <p>{basis==='gross'?'Gross throughout · fees missing':'Net after fees'} · Compared with {report.priorFrom} – {report.priorTo}</p>
    {!stats.closed?<p>No closes recorded in the selected week.</p>:<>
      <h3>Setup results</h3>
      <p>A saved break and retest takes priority over a discretionary tag.</p>
      {setups.map(({name,stats:s})=><div className="dr-row" key={name}>
        <div><strong>{name}</strong><small>{s.closed} closed · {s.wins} won / {s.losses} lost / {s.breakeven} flat before fees</small></div>
        <strong className={s[basis]>0?'green':s[basis]<0?'red':''}>{money(s[basis])}</strong>
      </div>)}
      <h3>Entry discipline</h3>
      <p>{followed} followed rules · {mixed} conflicting · {stats.closed-reviewed} without entry evidence</p>
      <small>Followed plan tag or all four entry checks passed, with no conflicting entry records.</small>
      <h3>Issues to review</h3>
      {issueList.length?issueList.map(([label,n])=>{
        const before=prior.problems.get(label)||0;
        return <div key={label} className="dr-row">
          <strong>{label}</strong><div>{n} of {stats.closed}{n>1?' · Repeated':''}
            <small>{prior.stats.closed?before+' of '+prior.stats.closed+' previously':'No previous closes'}</small></div>
        </div>;
      }):<p>No issues recorded in saved tags or checks.</p>}
      <small>Counts can overlap. Missing reviews leave gaps in this report.</small>
    </>}
  </section>;
}

export function WeeklyReport({day,trades,ibkr}){
  const [completed,set]=useState(false);
  const report=useMemo(()=>weeklyReport(day,trades||[],ibkr?.journal?.trades||[],completed),[day,trades,ibkr,completed]);
  return <>
    <div className="dr-nav">
      <button className={'button '+(!completed?'primary':'secondary')} aria-pressed={!completed} onClick={()=>set(false)}>Week to date</button>
      <button className={'button '+(completed?'primary':'secondary')} aria-pressed={completed} onClick={()=>set(true)}>Last full week</button>
    </div>
    <div><h3>{report.from} – {report.to}</h3>
      <small>New York close dates · Monday start · Compared with the same weekdays one week earlier. The current day may be incomplete.</small></div>
    {report.accounts.map(account=><Week key={account.key} account={account} report={report}/>)}
    {!report.accounts.length&&<p>{ibkr===null?'Loading IBKR journal…':'No closes in either period for available journals.'}</p>}
  </>;
}
