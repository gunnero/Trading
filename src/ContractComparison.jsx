import {TableScroll} from './TableScroll';
import {ExportLegs} from './ChainStudy';
import {contractSnapshot} from './data/desk-contract.mjs';
import {PremiumComparison} from './PremiumComparison';
import {QuoteTick} from './QuoteTick';
import {useState} from 'react';
import {Modal} from './DeskModal';
import {daysToExpiry,chainClock,closest,contractLabel,liquidityFlags,quoteState,spread} from './data/option-chain.mjs';
import {useDisplayTime} from './DisplayTime';

const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format;
const format=(n,d=3)=>Number.isFinite(n)?n.toFixed(d):'—';
const fresh=(t,now,ms)=>Number.isFinite(t)&&t>=now-ms&&t<=now+1000;
const fields=['Status','Ask × 100','Bid / ask','Spread','Volume','Open interest','Delta','Gamma','Theta','Vega','IV','Liquidity','Bid / ask received'];
const metricGroups={
  'All metrics':fields,
  Pricing:['Ask × 100','Bid / ask','Spread'],
  Liquidity:['Spread','Volume','Open interest','Liquidity'],
  'Greeks and IV':['Delta','Gamma','Theta','Vega','IV'],
};
function metrics(leg,now,clock,stamp){
  if(!leg)return ['Outside window'];
  if(leg.reason)return [leg.reason];
  const state=quoteState(leg,clock,now);
  if(state!=='Live')return [state];
  const model=fresh(leg.model?.at,now,15000)?leg.model:{};
  const flags=liquidityFlags(leg,clock,now);
  const count=k=>fresh(leg[k+'At'],now,300000)&&Number.isSafeInteger(leg[k])&&leg[k]>=0?leg[k].toLocaleString('en-US'):'—';
  return [state,<QuoteTick key={leg.key} value={leg.ask} at={leg.askAt}>{money(100*leg.ask)}</QuoteTick>,money(leg.bid)+' / '+money(leg.ask),format(spread(leg).percent,2)+'%',
    count('volume'),count('oi'),...['delta','gamma','theta','vega'].map(k=>format(model[k],4)),
    Number.isFinite(model.iv)?format(model.iv*100,1)+'%':'—',
    flags.flags.join(', ')||(flags.complete?'No flags':'Partial'),stamp(leg.bidAt,true)+' / '+stamp(leg.askAt,true)];
}

export function ContractComparison({askContract,frame,rows:windowRows,selected,pins,extra=[],clock,now,spot}){
  const rows=[...windowRows,...pins.filter(p=>!windowRows.some(r=>r.key===p.key)).map(p=>({...p,...extra.find(r=>r.key===p.key)}))];
  const [chart,show]=useState(false);
  const [metric,chooseMetric]=useState('All metrics');
  const includes=field=>field==='Status'||field==='Bid / ask received'||metricGroups[metric].includes(field);
  const [keys,set]=useState(null);
  const {clockTime,zoneLabel}=useDisplayTime();
  function start(){
    show(false);chooseMetric('All metrics');
    const atm=closest(windowRows.map(r=>r.strike),spot);
    const available=[selected,...pins.filter(p=>p.symbol===windowRows[0]?.symbol).map(p=>p.key)].filter(k=>rows.some(r=>r.key===k));
    const defaults=[...new Set([...available,...rows.filter(r=>r.strike===atm).map(r=>r.key),...rows.map(r=>r.key)])];
    set(defaults.slice(0,Math.min(4,Math.max(2,new Set(available).size))));
  }
  const columns=keys?.map(key=>{
    const leg=rows.find(r=>r.key===key);
    return metrics(leg,now,chainClock(now,leg?.symbol),clockTime);
  });
  return <>
    <button className="oc-date" onClick={start} disabled={rows.length<2}>Compare</button>
    {keys&&<Modal wide title="Compare contracts" onClose={()=>set(null)} subtitle={'IBKR · Expirations in New York · Quotes in '+zoneLabel}>
      <div className="oc-compare">
        <ExportLegs legs={keys.map(key=>rows.find(r=>r.key===key)).filter(Boolean)} now={now}/>
        <p>Pin a contract, switch expiration and select another to compare across dates. Choose 2–4 contracts.</p>
        <div className="oc-actions">{[2,3,4].map(n=><button key={n} className="oc-date" disabled={n>rows.length}
          aria-pressed={keys.length===n} onClick={()=>set([...keys,...rows.map(r=>r.key).filter(k=>!keys.includes(k))].slice(0,n))}>{n} contracts</button>)}
          <button className="button secondary" disabled={keys.some(k=>!rows.find(r=>r.key===k))} onClick={()=>{
            const comparison=keys.map(k=>contractSnapshot(rows.find(r=>r.key===k),frame,now));
            askContract({...comparison[0],comparison});
          }}>Compare in Ask DESK</button></div>
        {keys.length===2&&<div className="oc-actions">
          <button className="oc-date" aria-pressed={chart} onClick={()=>show(!chart)}>Compare premiums</button>
        </div>}
        {keys.length===2&&chart&&<PremiumComparison legs={keys.map(key=>rows.find(r=>r.key===key))}/>}
        <div className="oc-actions" role="group" aria-label="Filter contract metrics">
          {Object.keys(metricGroups).map(name=><button type="button" className="oc-date" key={name}
            aria-pressed={metric===name} onClick={()=>chooseMetric(name)}>{name}</button>)}
        </div>
        <TableScroll label="Contract comparison" className="oc-compare-scroll" resetOn={metric}><table aria-label="Contract metrics">
          <thead><tr><th scope="col">Contract</th>{keys.map((key,i)=><th scope="col" key={i}>
            <select aria-label={'Contract '+(i+1)} value={key} onChange={e=>set(keys.map((k,j)=>i===j?e.target.value:k))}>
              {!rows.some(r=>r.key===key)&&<option value={key}>Unavailable</option>}
              {rows.map(r=><option key={r.key} value={r.key} disabled={r.key!==key&&keys.includes(r.key)}>{contractLabel(r)} · {r.expiry}</option>)}
            </select>
          </th>)}</tr></thead>
          <tbody><tr><th scope="row">Expiration</th>{keys.map(key=>{
            const leg=rows.find(r=>r.key===key);
            return <td key={key}>{leg?leg.expiry+' · '+daysToExpiry(clock.today,leg.expiry)+' DTE':'—'}</td>;
          })}</tr>{fields.map((field,i)=>includes(field)&&<tr key={field}><th scope="row">{field}</th>
            {columns.map((values,j)=><td key={j} className={i===0&&values[i]==='Live'?'green':''}>{values[i]??'—'}</td>)}
          </tr>)}</tbody>
        </table></TableScroll>
        <small>Ask × 100 is the quoted premium for one contract before fees. Dashes indicate missing or stale readings. Times use {zoneLabel}.</small>
      </div>
    </Modal>}
  </>;
}
