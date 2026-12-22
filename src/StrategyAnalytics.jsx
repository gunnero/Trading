import {useMemo,useState} from 'react';
import {money} from './data/journal.mjs';
import {analyzeTrades} from './data/strategy-analytics.mjs';
import {useRecords} from './useRecapRecords';
import {useIntraday} from './SessionStats';

const categories={
  setup:['Setup','Based on saved break and retest checks and the Discretionary tag.'],
  time:['Entry time','Grouped by hour of entry in New York time.'],
  expiry:['Days to expiry','Calendar days from the New York entry date to contract expiration.'],
  spread:['Entry spread','IBKR only. Bid–ask width as a percentage of midpoint from an exact contract quote observed within 5 seconds before entry. Quote recordings last up to 7 days, as set in Workspace.'],
  market:['Market conditions','QQQ and SPY compared with their regular opens at the last completed 5m interval by entry. Yahoo Finance history is limited and may be delayed.']
};
const valid=data=>Array.isArray(data?.spreads);
function SpreadResults(props){
  const data=useRecords('/api/options/strategy-spreads?day='+props.day,valid);
  if(data===null)return <p>Checking recorded quotes…</p>;
  return <>
    {!data&&<p role="alert">Quote history unavailable.</p>}
    {data?.truncated&&<p>Coverage limited to 200 most recent eligible entries.</p>}
    <Results {...props} spreads={data?.day===props.day?data.spreads:[]}/>
  </>;
}
function MarketResults(props){
  const q=useIntraday('QQQ'),s=useIntraday('SPY');
  const sources=[q,s];
  if(sources.some(d=>d.status==='loading'))return <p>Loading QQQ and SPY history…</p>;
  return <>
    {sources.some(d=>d.status==='unavailable')&&<p role="alert">Market history unavailable.</p>}
    {sources.some(d=>d.status==='stale')&&<p>Using cached market history.</p>}
    <Results {...props} qqq={q.days} spy={s.days}/>
  </>;
}
function Results({workspace,synced,day,days,group,spreads,qqq,spy}){
  const accounts=useMemo(()=>analyzeTrades({workspace,synced,day,days,group,spreads,qqq,spy}),
    [workspace,synced,day,days,group,spreads,qqq,spy]);
  if(!accounts.length)return <p>No closed trades found in available records.</p>;
  return accounts.map(({key,source,firm,account,count,basis,rows})=>
    <article key={key}>
      <h3>{firm} · {account}</h3>
      <p>{source} · {count} closed · {basis==='net'?'Net after fees':'Gross throughout this account because fees are missing'}</p>
      {rows.map(r=><div className="dr-row" key={r.name}>
        <div><strong>{r.name}</strong><small>{r.wins} of {r.count} won ({r.winRate.toFixed(1)}%){r.count<10?' · Small sample':''}</small></div>
        <div><strong className={r.total>0?'green':r.total<0?'red':''}>{money(r.total)}</strong><small>{money(r.average)} per close</small></div>
      </div>)}
    </article>);
}

export function StrategyAnalytics({day,workspace,ibkr}){
  const [days,range]=useState(30),[group,choose]=useState('setup');
  const View=group==='spread'?SpreadResults:group==='market'?MarketResults:Results;
  return <section className="dr-risk">
    <h3>Strategy analytics</h3>
    <p>Journal closes through {day} · New York dates · USD</p>
    <div className="dr-controls">
      <label>Compare by<select aria-label="Compare by" value={group} onChange={e=>choose(e.target.value)}>
        {Object.entries(categories).map(([k,[label]])=><option value={k} key={k}>{label}</option>)}
      </select></label>
      <label>History<select aria-label="History" value={days} onChange={e=>range(+e.target.value)}>
        {[7,30,90,0].map(n=><option value={n} key={n}>{n?n+' calendar days':'All available'}</option>)}
      </select></label>
    </div>
    <p>{categories[group][1]}</p>
    {ibkr===null?<p>Loading journal…</p>:<View key={day} workspace={workspace} synced={ibkr?.journal?.trades||[]} day={day} days={days} group={group}/>}
    <small>Wins use results before fees. Partial closes may count separately. Fewer than 10 closes are flagged as a small sample. Unavailable includes missing evidence.</small>
  </section>;
}
