import {useMemo,useState} from 'react';
import {closingReport,reportDay} from './data/closing-report.mjs';
import {money} from './data/journal.mjs';
import {useDisplayTime} from './DisplayTime';
import {useRecords} from './useRecapRecords';
import './closing-report.css';

const strategyData=x=>Array.isArray(x?.rows);
const journalData=x=>Array.isArray(x?.journal?.trades);

export function ReportBody({day,trades,strategy,ibkr}){
  const {clockTime}=useDisplayTime();
  const report=useMemo(()=>closingReport(day,trades||[],ibkr?.journal?.trades||[],strategy),[day,trades,strategy,ibkr]);
  const {accounts,confirmed,skipped,waiting,undecided,coverage,actions}=report;
  if(strategy===null||ibkr===null)return <p role="status">Reading saved records…</p>;
  const pending=[...skipped,...waiting,...undecided].sort((a,b)=>b.confirmedAt-a.confirmedAt);
  return <div className="closing-body">
    <div>
      <strong>Trades and entry checks</strong>
      {!ibkr&&<p className="amber">IBKR journal unavailable. Workspace records only.</p>}
      {!accounts.length&&<p>No entries or exits in the available journals.</p>}
      {accounts.map(a=><div key={a.key} className="closing-account">
        <b>{a.firm} · {a.account} · {a.source}</b>
        <p>{a.stats.closed} closed {a.stats.closed>0&&<>· {money(a.stats.net??a.stats.gross)} {a.stats.missingFees?'gross, fees missing':'net'} </>}· {a.carried} carried forward from new entries</p>
        <p>{a.passed} passed all four checks · {a.failed} with failures · {a.incomplete} incomplete</p>
        {a.failures.map(f=><p className="amber" key={f.label}>Review {f.count} × {f.label}</p>)}
      </div>)}
      <small>USD options by exit date. Checks use entry date. Split fills can produce multiple journal rows. Sources may overlap.</small>
    </div>
    <div>
      <strong>Setups to review</strong>
      {strategy?<><p>{confirmed} confirmed · {skipped.length} skipped · {waiting.length} waiting · {undecided.length} without a decision</p>
        {pending.slice(0,4).map(r=><p className="closing-item" key={r.id}>{clockTime(r.confirmedAt*1000)} · {r.symbol} {r.direction} · {r.frame} · {r.decision==='skip'?'Skipped':r.decision==='wait'?'Waiting':'No decision'}</p>)}
        {pending.length>4&&<p>{pending.length-4} more in Strategy</p>}
        <small>{coverage?coverage.scans+' scans, '+coverage.gaps+' with gaps':'No scan coverage recorded'}{strategy.truncated?' · Latest 1,000 only':''}. Decisions do not establish fills or missed gains.</small>
      </>:<p className="amber">Strategy history unavailable.</p>}
      <h4>Before the next session</h4>
      {actions.map(text=><p key={text}>{text}</p>)}
      {!ibkr&&<p>Check the IBKR journal connection.</p>}
      {!actions.length&&ibkr&&<p>{accounts.length?'Compare the entry checks above with your playbook.':'Verify journal coverage and prepare the next level sheet.'}</p>}
    </div>
  </div>;
}

function Snapshot({day,trades,onOpen,refresh}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const [at]=useState(Date.now);
  const strategy=useRecords('/api/desk/strategy',strategyData);
  const ibkr=useRecords('/api/journal/ibkr',journalData);
  return <>
    <summary>End-of-day report <span>{day} · New York</span>
      {strategy&&<span>{strategy.rows.filter(r=>r.day===day&&r.qualified).length} confirmed</span>}
    </summary>
    <ReportBody day={day} trades={trades} strategy={strategy} ibkr={ibkr}/>
    <footer>
      <small>Opened {journalStamp(at)} {zoneLabel} · {ibkr?.lastSuccess?'IBKR sync '+journalStamp(ibkr.lastSuccess):'No IBKR sync time'} {ibkr?.message}</small>
      <button className="text-button" onClick={refresh}>Refresh report</button>
      <button className="text-button" onClick={onOpen}>Full recap</button>
    </footer>
  </>;
}

export function ClosingReport({now,trades,onOpen}){
  const [version,setVersion]=useState(0);
  const day=useMemo(()=>reportDay(now),[now]);
  return day&&<details className="closing-report" key={day}>
    <Snapshot key={version} day={day} trades={trades} onOpen={onOpen} refresh={()=>setVersion(v=>v+1)}/>
  </details>;
}
