import {RecordTable} from './RecordTable';
import {useState} from 'react';
import {useOptions} from './useOptionChain';
import {useDisplayTime} from './DisplayTime';
import {latestExpiries,comparison} from './data/expiry-workspace.mjs';

const number=(value,d=3)=>Number.isFinite(value)?value.toLocaleString('en-US',{maximumFractionDigits:d}):'—';
const percent=value=>Number.isFinite(value)?number(value*100,2)+'%':'—';

function CompareWindows({result,chain,go,active,ready}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const [chosen,choose]=useState(null),[side,select]=useState(active?.right||'C'),[strike,setStrike]=useState('');
  if(!ready||!result.records.length)
    return <p role="status">{result.status==='loading'?'Reading captures…':ready?'No recorded windows. Open two listed expirations during regular hours.':'Recorded windows unavailable.'}</p>;
  const samples=latestExpiries(result.records),dates=[...samples.keys()].sort();
  const selected=(chosen||[...new Set([chain.expiry,...dates])].filter(d=>samples.has(d)).slice(0,4)).filter(d=>samples.has(d));
  const windows=selected.map(date=>samples.get(date));
  const strikes=[...new Set(windows.flatMap(s=>s.rows.filter(r=>r.right===side).map(r=>r.strike)))].sort((a,b)=>a-b);
  const rows=comparison(windows,side,strike),baseline=rows[0]?.quote?.mid;
  return <>
    <p>IBKR · {result.selected} · Latest recorded window per expiry in {zoneLabel}. Captures can differ in time. Visit each expiration during regular hours to record available quotes.</p>
    <div className="oc-actions" role="group" aria-label="Compare up to four expirations">
      {dates.map(date=><button key={date} className="oc-date" aria-pressed={selected.includes(date)}
        disabled={!selected.includes(date)&&selected.length>=4}
        onClick={()=>choose(selected.includes(date)?selected.filter(d=>d!==date):[...selected,date])}>
        {date}{date===selected[0]?' · Base':''}</button>)}
    </div>
    <div className="oc-actions">
      <select aria-label="Compare calls or puts" value={side} onChange={e=>select(e.target.value)}>
        <option value="C">Calls</option><option value="P">Puts</option>
      </select>
      <select aria-label="Comparison strike" value={strike} onChange={e=>setStrike(e.target.value)}>
        <option value="">Nearest recorded ATM per expiry</option>
        {[...new Set([...strikes,...(strike?[+strike]:[])])].map(n=><option key={n} value={n}>Strike {n}</option>)}
      </select>
      {active&&<button className="text-button" onClick={()=>{setStrike(String(active.strike));select(active.right);}}>Use selected strike</button>}
    </div>
    {rows.length<2&&<p role="status">{dates.length>1?'Choose two to four expirations.':'Only one expiration recorded for this session.'}</p>}
    {!!rows.length&&<RecordTable label="Recorded expiration comparison" className="chain-scroll" rows={rows} columns={[
      ['Expiry',r=>r.expiry],['Observed',r=>r.at],['Spot',r=>r.spot,'numeric'],['Strike',r=>r.row?r.target:null,'numeric'],
      ['Bid',r=>r.row?.bid,'numeric'],['Ask',r=>r.row?.ask,'numeric'],['Mid',r=>r.quote?.mid,'numeric'],
      ['Mid − base',r=>Number.isFinite(r.quote?.mid)&&Number.isFinite(baseline)?r.quote.mid-baseline:null,'numeric'],
      ['Width',r=>r.quote?.width,'numeric'],['IV',r=>r.row?.iv,'numeric'],['Volume',r=>r.row?.volume,'numeric'],
      ['OI',r=>r.row?.oi,'numeric'],['Chain']
    ]}>{({expiry,at,spot,row,quote,target})=><tr key={expiry}>
        <th>{expiry}</th><td>{journalStamp(at)}</td><td>{number(spot)}</td><td>{row?number(target):'Missing'}</td>
        <td>{number(row?.bid)}</td><td>{number(row?.ask)}</td><td>{number(quote?.mid)}</td>
        <td>{expiry!==rows[0].expiry?(Number.isFinite(quote?.mid)&&Number.isFinite(baseline)?number(quote.mid-baseline):'—'):'Base'}</td><td>{number(quote?.width)}</td>
        <td>{percent(row?.iv)}</td><td>{number(row?.volume)}</td><td>{number(row?.oi)}</td>
        <td>{row&&chain.dates?.includes(expiry)?<button className="text-button" onClick={()=>go({...row,expiry})}>Open</button>:'—'}</td>
      </tr>}</RecordTable>}
    <small>USD per share · Width is ask minus bid. Mid differences use the first selected expiry. Missing strikes stay blank. Recorded prices can be old.</small>
  </>;
}

export function ExpiryWorkspace(props){
  const [day,choose]=useState(''),[revision,reload]=useState(0);
  const result=useOptions('observations?'+new URLSearchParams({listing:props.listing,day}),revision,60000);
  const ready=result.listing===props.listing&&Array.isArray(result.records)&&(!day||day===result.selected);
  return <>
    <div className="oc-actions">
      <select aria-label="Comparison session" value={day} onChange={e=>choose(e.target.value)}>
        <option value="">Latest recorded session</option>{result.dates?.map(d=><option key={d}>{d}</option>)}
      </select>
      <button className="text-button" onClick={()=>reload(n=>n+1)}>Refresh captures</button>
    </div>
    <CompareWindows key={day} {...props} result={result} ready={ready}/>
  </>;
}
