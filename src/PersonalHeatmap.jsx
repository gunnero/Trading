import {useMemo,useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {money} from './data/journal.mjs';
import {journalAccounts,performanceMap} from './data/day-recap.mjs';

const weekdays=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
export default function PersonalHeatmap({day,trades,ibkr}){
  const {settings,zoneLabel}=useDisplayTime();
  const [scope,setScope]=useState(''),[range,setRange]=useState(90),[setup,setSetup]=useState('');
  const accounts=useMemo(()=>journalAccounts(trades||[],ibkr?.journal?.trades||[]),[trades,ibkr]);
  const account=accounts.find(a=>a.key===scope)||accounts[0];
  const map=useMemo(()=>performanceMap(account?.trades||[],day,range,settings.timeZone,setup),
    [day,range,account,settings.timeZone,setup]);
  const columns=weekdays.filter((w,i)=>i<5||map.hours.some(h=>map.cells.has(w+h)));
  const hour=h=>settings.hourCycle==='h12'?((Number(h)%12)||12)+(Number(h)<12?' AM':' PM'):h+':00';
  return <section>
    <h3>Performance heatmap</h3>
    <p>Entry weekday and hour in {zoneLabel}. Includes trades closed through {day} by New York date.</p>
    <div className="dr-controls">
      <label>Journal account<select value={account?.key||''} onChange={e=>{setScope(e.target.value);setSetup('');}}>
        {accounts.map(a=><option value={a.key} key={a.key}>{a.source} · {a.firm} · {a.account}</option>)}
      </select></label>
      <label>Period<select value={range} onChange={e=>setRange(Number(e.target.value))}>
        {[30,90,365,0].map(n=><option key={n} value={n}>{n?n+' days':'All history'}</option>)}
      </select></label>
      <label>Setup or tag<select value={setup} onChange={e=>setSetup(e.target.value)}>
        <option value="">All trades</option><option value="checks">Break &amp; retest · all 4 checks</option>
        {[...new Set([...map.tags,...(setup.startsWith('tag:')?[setup.slice(4)]:[])])].map(t=><option key={t} value={'tag:'+t}>{t}</option>)}
      </select></label>
    </div>
    {map.count?<>
      <div className="dr-line"><strong>{money(map.total)} · {map.count} closed</strong>
        <span>{map.basis==='gross'?'Gross throughout · fees missing':'Net after fees'} · USD</span></div>
      <div className="dr-scroll" role="region" aria-label="Entry time results" tabIndex={0}>
        <table className="dr-map"><thead><tr><th scope="col">Hour</th>{columns.map(w=><th key={w} scope="col">{w}</th>)}</tr></thead>
          <tbody>{map.hours.map(h=><tr key={h}><th scope="row">{hour(h)}</th>{columns.map(w=>{
            const cell=map.cells.get(w+h);
            if(!cell)return <td key={w}>—</td>;
            const {result,count}=cell;
            return <td key={w} style={{'--weight':(10+23*Math.abs(result)/(map.max||1))+'%'}} data-tone={result>0?'gain':result<0?'loss':'flat'}>
              <strong>{money(result)}</strong><small>{count} {count===1?'trade':'trades'}</small>
            </td>;
          })}</tr>)}</tbody>
        </table>
      </div>
      <small>Stronger shading means a larger total gain or loss. A dash means no trades. Only hours with entries are shown.</small>
    </>:<p>{ibkr===null?'Loading records…':'No closed trades match these filters.'}</p>}
  </section>;
}
