import {useEffect,useState} from 'react';
import {Modal} from './DeskModal';
import {readView,writeView} from './useDeskView';
import {contractLabel,quoteState,spread} from './data/option-chain.mjs';

const storage='trading-desk.contract-alerts.v1';
const fields={bid:'Bid ($)',ask:'Ask ($)',spread:'Spread (% of midpoint)'};
function saved(){
  const raw=readView(storage);
  return Array.isArray(raw)?raw.filter(a=>typeof a?.id==='string'&&typeof a.key==='string'&&typeof a.label==='string'&&
    Number.isFinite(a.target)&&a.target>=0&&Object.hasOwn(fields,a.field)&&typeof a.above==='boolean').slice(0,12):[];
}
const describe=a=>a.label+' · '+fields[a.field]+(a.above?' ≥ ':' ≤ ')+a.target;

export function ContractAlerts({active,rows,clock,now}){
  const [alerts,set]=useState(saved),[show,open]=useState(false),[newHits,notify]=useState([]);
  const [warning,warn]=useState(false);
  const row=a=>rows.find(c=>c.key===a.key&&(c.listing||c.symbol)===a.listing);
  function save(items){
    set(items);
    writeView(storage,items);
    warn(JSON.stringify(readView(storage))!==JSON.stringify(items));
  }
  useEffect(()=>{
    const sync=e=>{if(e.key===storage)set(saved());};
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  useEffect(()=>{
    if(document.hidden||!alerts.length)return;
    const hits=alerts.filter(a=>{
      const leg=row(a);
      if(a.hit||quoteState(leg,clock,now)!=='Live')return false;
      const value=a.field==='spread'?spread(leg).percent:leg[a.field];
      return a.above?value>=a.target:value<=a.target;
    });
    if(!hits.length)return;
    notify(old=>[...hits,...old].slice(0,12));
    save(alerts.map(a=>hits.includes(a)?{...a,hit:true}:a));
  },[alerts,rows,clock,now]);
  function add(event){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const rule={id:crypto.randomUUID(),key:active.key,listing:active.listing||active.symbol,
      label:contractLabel(active)+' · '+active.expiry,field:form.get('field'),above:form.get('direction')==='above',target:Number(form.get('target'))};
    save([...alerts,rule]);
    event.currentTarget.reset();
  }
  const pending=newHits.filter(h=>alerts.some(a=>a.id===h.id&&a.hit));
  return <>
    <button className="oc-date" onClick={()=>open(true)}>Contract alerts{alerts.length?' · '+alerts.length:''}</button>
    {show&&<Modal title="Contract alerts" onClose={()=>open(false)}>
      <div className="oc-calc">
        <small>One-time alerts in this browser. Only live contracts in the current window are monitored while Options Chain is visible. An already met condition triggers immediately.</small>
        {active&&alerts.length<12?<form className="oc-alert-form" key={active.key} onSubmit={add}>
          <strong>{contractLabel(active)} · {active.expiry}</strong>
          <select name="field" aria-label="Alert field">{Object.entries(fields).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
          <select name="direction" aria-label="Trigger when"><option value="above">At or above</option><option value="below">At or below</option></select>
          <label>Threshold<input type="number" name="target" required min="0" step="any"/></label>
          <button className="button primary">Add alert</button>
        </form>:<p>{!active?'Select a contract to add an alert.':'Remove an alert to add another.'}</p>}
        {warning&&<small>Browser storage unavailable. Alerts are temporary.</small>}
        {alerts.map(a=>{
          const state=row(a)?quoteState(row(a),clock,now):'Outside window';
          return <div key={a.id} className="oc-line">
            <div>{describe(a)}<br/><strong className={a.hit?'amber':''}>{a.hit?'Triggered':state==='Live'?'Watching':'Paused · '+state}</strong></div>
            <button className="text-button" onClick={()=>save(alerts.filter(item=>item.id!==a.id))}>Remove alert</button>
          </div>;
        })}
      </div>
    </Modal>}
    {!!pending.length&&!show&&<aside className="oc-volume-alert oc-threshold" role="alert">
      <div className="oc-line"><strong>Contract alert</strong><button onClick={()=>notify([])}>Dismiss</button></div>
      {pending.map(a=><p key={a.id}>{describe(a)}</p>)}
    </aside>}
  </>;
}
