import {useDisplayTime} from './DisplayTime';
import {contractLabel} from './data/option-chain.mjs';
const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format;

export {filtered} from './data/print-filters.mjs';

export function PrintStudy({rows,filters,change,sample}){
  const tags=[...new Set([...sample.flatMap(r=>r.execution||[]),filters.tag].filter(Boolean))];
  const {clockTime,zoneLabel}=useDisplayTime();
  const buckets=new Map(),groups=new Map();
  for(const row of rows){
    const time=Math.floor(row.at/900000)*900000;
    const bucket=buckets.get(time)||{C:0,P:0};bucket[row.right]+=row.premium;buckets.set(time,bucket);
    const key=[row.key,row.expiry,row.strike,row.right].join('/');
    const group=groups.get(key)||{key,row,count:0,premium:0};
    group.count++;group.premium+=row.premium;
    groups.set(key,group);
  }
  const repeats=[...groups.values()].filter(g=>g.count>1).sort((a,b)=>b.premium-a.premium);
  const peak=Math.max(1,...[...buckets.values()].map(r=>r.C+r.P));
  return <details className="chain-study">
    <summary>Print filters, repeats &amp; premium timeline</summary>
    <div className="oc-actions">
      <select aria-label="Print side" value={filters.side||''} onChange={e=>change({...filters,side:e.target.value})}>
        <option value="">Calls and puts</option><option value="C">Calls</option><option value="P">Puts</option>
      </select>
      {[['premium','Minimum premium'],['size','Minimum size'],['expiry','Print expiration'],['strike','Exact strike']].map(([key,label])=>
        <label key={key}>{label} <input type={key==='expiry'?'date':'number'} min={key==='expiry'?undefined:0} step={key==='size'?1:'any'}
          value={filters[key]||''} onChange={e=>change({...filters,[key]:e.target.value})}/></label>)}
      <label>Execution tag <select disabled={!tags.length} value={filters.tag||''} onChange={e=>change({...filters,tag:e.target.value})}>
        <option value="">{tags.length?'All prints':'No execution tags reported'}</option>
        {tags.map(tag=><option key={tag} value={tag}>{tag.replaceAll('_',' ')}</option>)}
      </select></label>
      {['from','until'].map(key=><label key={key}>{key==='from'?'Executed from':'Through'} (NY) <input type="time" value={filters[key]||''}
        onChange={e=>change({...filters,[key]:e.target.value})}/></label>)}
      <label>Min. size / volume % <input type="number" min="0" max="100" step="any" value={filters.share||''}
        onChange={e=>change({...filters,share:e.target.value})}/></label>
      <button className="text-button" onClick={()=>change({})}>Reset print filters</button>
    </div>
    {filters.from&&filters.until&&filters.until<filters.from&&<p role="alert">End time must follow the start time within one NY session.</p>}
    <p>Execution filters use provider tags when available, New York execution times and print size as a share of reported contract volume.</p>
    <p>15-minute intervals · {zoneLabel} · Single-leg ask-side sample only. Empty intervals are omitted.</p>
    {[...buckets.keys()].sort((a,b)=>a-b).map(time=>{
      const bucket=buckets.get(time);
      return <div key={time}>
        <small>{clockTime(time)} · Calls {money(bucket.C)} · Puts {money(bucket.P)}</small>
        <div style={{display:'flex',height:6,marginBottom:7}}>
          <span style={{background:'var(--green)',width:100*bucket.C/peak+'%'}}/>
          <span style={{background:'var(--red)',width:100*bucket.P/peak+'%'}}/>
        </div>
      </div>;
    })}
    <h3>Repeated contracts · {repeats.length}</h3>
    {repeats.map(g=><p key={g.key}>{contractLabel(g.row)} · {g.row.expiry} · {g.count} prints · {money(g.premium)}</p>)}
  </details>;
}
