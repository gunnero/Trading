import {useEffect,useState} from 'react';
import {contractLabel} from './data/option-chain.mjs';
import {volumePace} from './data/desk-activity.mjs';

export function VolumePace({chain,now,inspect}){
  const [pace,setPace]=useState(null),[sort,setSort]=useState(0);
  useEffect(()=>{
    const reset=()=>setPace(null);
    document.addEventListener('visibilitychange',reset);
    return ()=>document.removeEventListener('visibilitychange',reset);
  },[]);
  useEffect(()=>{
    if(!document.hidden)setPace(previous=>volumePace(previous,chain,now));
  },[chain,now]);
  const rows=(pace?.rows||[]).filter(r=>r.changes.some(v=>v!==null)).sort((a,b)=>
    (b.changes[sort]??-1)-(a.changes[sort]??-1)||a.leg.strike-b.leg.strike);
  const best=rows[0];
  return <details className="oc-pace">
    <summary>Volume acceleration <span>{best?.changes[sort]>0?
      contractLabel(best.leg)+' · +'+best.changes[sort].toLocaleString('en-US')+' in '+[1,3,5][sort]+'m':
      !pace?.rows.length?'Waiting for live volume':!rows.length?'Collecting readings…':'View changes'}</span></summary>
    <small>IBKR · {chain.symbol} · {chain.expiry} · Added contracts while visible. Faster means the last minute beat the average of the previous two. A dash means insufficient history.</small>
    <div className="oc-pace-row"><strong>Contract</strong>{[1,3,5].map((n,i)=>
      <button key={n} aria-pressed={sort===i} onClick={()=>setSort(i)}>{n}m {sort===i?'↓':''}</button>)}</div>
    {rows.map(({leg,changes,faster})=><button className="oc-pace-row" key={leg.key} onClick={()=>inspect(leg)}>
      <span>{leg.strike} {leg.right==='C'?'Call':'Put'} {faster&&<b>Faster</b>}</span>
      {changes.map((n,i)=><span key={i}>{n===null?'—':n.toLocaleString('en-US')}</span>)}
    </button>)}
    {!rows.length&&<p className="muted">The first column needs one minute of fresh readings in this window.</p>}
  </details>;
}
