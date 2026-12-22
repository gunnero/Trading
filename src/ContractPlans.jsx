import {RiskOverview} from './SidebarRisk';
import {JournalNotes} from './TradeNotes';
import {useState} from 'react';
import {optionRequest,useOptions} from './useOptionChain';
import {Modal} from './DeskModal';
import {useDisplayTime} from './DisplayTime';
import {contractLabel,quoteState} from './data/option-chain.mjs';
import {planTerms} from './data/contract-plan.mjs';
import './contract-plans.css';

const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n);
const fields={entry:'Entry',stop:'Stop',target:'Target',quantity:'Contracts',fees:'Round-trip fee per contract'};
function estimate(t){
  return <div className="plan-estimate">
    <span>Estimated risk at stop <b>{money(t.risk)}</b></span><span>At target <b>{money(t.reward)}</b></span>
  </div>;
}
export function CreateContractPlan({leg,clock,now,discussion,read,question}){
  const [draft,edit]=useState(null),[busy,wait]=useState(false),[error,report]=useState(''),[saved,done]=useState(false);
  function start(side){
    const live=read?read():quoteState(leg,clock,now)==='Live'?leg:null;
    const price=live?(side==='long'?live.ask:live.bid):'';
    edit({side,entry:price,stop:'',target:'',quantity:1,fees:0,note:draft?.note??question?.slice(0,500)??''});
    report('');done(false);
  }
  const terms=draft&&planTerms({side:draft.side,...Object.fromEntries(Object.keys(fields).map(k=>[k,draft[k]===''?null:+draft[k]]))});
  async function save(e){
    e.preventDefault();if(busy||!terms)return;
    wait(true);report('');
    try{
      await optionRequest('plans',new AbortController().signal,{...terms,key:leg.key,action:'create',note:draft.note,discussion});
      edit(null);done(true);
    }catch(e){report(e.message);}finally{wait(false);}
  }
  return <>
    <button className="button secondary" onClick={()=>start('long')}>{discussion?'Create plan from chat':'Create plan'}</button>
    {saved&&<a href="#journal/plans">Plan saved · View plans</a>}
    {draft&&<Modal title="Contract plan" subtitle={contractLabel(leg)+' · '+leg.expiry} onClose={()=>{if(!busy)edit(null);}}>
      <form className="oc-calc" onSubmit={save}>
        {discussion&&<p>Linked to this Ask DESK message. Review the entry and add your own stop, target and size.</p>}
        <div className="oc-switch">{['long','short'].map(side=><button key={side} type="button" disabled={busy}
          aria-pressed={draft.side===side} onClick={()=>{if(side!==draft.side)start(side);}}>{side==='long'?'Long':'Short'}</button>)}</div>
        <small>USD per share. Entry starts at the live {draft.side==='long'?'ask':'bid'} if available and stays fixed until edited.</small>
        <div className="oc-calc-fields">{Object.entries(fields).map(([key,label])=><label key={key}>{label}
          <input required type="number" min={key==='quantity'?1:0} step={key==='fees'?'.01':key==='quantity'?1:'.0001'}
            disabled={busy} value={draft[key]} onChange={e=>edit({...draft,[key]:e.target.value})}/></label>)}</div>
        <label>Setup note<input value={draft.note} maxLength={500} disabled={busy} onChange={e=>edit({...draft,note:e.target.value})}/></label>
        <RiskOverview proposed={terms?.risk}/>
        {terms?estimate(terms):<p>{draft.side==='long'?'Stop below entry, target above.':'Stop above entry, target below.'}</p>}
        <small>Assumes fills at your prices and 100 shares per contract. Includes entered fees. Losses can exceed this estimate. No order is sent.</small>
        {error&&<p role="alert">{error}</p>}
        <button className="button primary" disabled={!terms||busy}>Save contract plan</button>
      </form>
    </Modal>}
  </>;
}

export function ContractPlans(){
  const [revision,reload]=useState(0),[busy,wait]=useState(false),[error,report]=useState('');
  const {journalStamp,zoneLabel}=useDisplayTime();
  const data=useOptions('plans',revision,60000);
  const [alertRefresh,refresh]=useState(0);
  const alerts=useOptions(data.plans?.length?'alerts':null,alertRefresh,5000);
  async function toggle(plan,level,rule){
    if(busy)return;
    wait(true);report('');
    try{
      await optionRequest('alerts',new AbortController().signal,rule?{action:'remove',id:rule.id}:{action:'plan',id:plan.id,level});
      refresh(n=>n+1);
    }catch(e){report(e.message);}finally{wait(false);}
  }
  async function remove(plan){
    if(busy||!window.confirm('Delete this '+contractLabel(plan)+' plan and its review reference?'))return;
    wait(true);report('');
    try{
      await optionRequest('plans',new AbortController().signal,{action:'delete',id:plan.id});
      reload(n=>n+1);
    }catch(e){report(e.message);}finally{wait(false);}
  }
  return <section className="contract-plans" aria-label="Contract plans">
    <JournalNotes/>
    <h2>Contract plans {data.plans?.length||''}</h2>
    {error&&<p role="alert">{error}</p>}
    {!data.plans?<p>{data.status==='loading'?'Loading…':'Contract plans unavailable.'}</p>:
      !data.plans.length?<p>Select a contract in <a href="#options">Options Chain</a> to create a plan.</p>:
      <div>{data.plans.map(p=><article key={p.id}>
        <header><strong>{contractLabel(p)} · {p.expiry}</strong>
          <button className="text-button" disabled={busy} onClick={()=>remove(p)}>Delete plan</button></header>
        <small>{journalStamp(p.created)} {zoneLabel} · {p.side} × {p.quantity} · USD per share</small>
        <p>Entry ${p.entry} · Stop ${p.stop} · Target ${p.target} · Fees ${p.fees}/contract</p>
        {estimate(p)}{p.note&&<p>{p.note}</p>}
        <details className="plan-alerts">
          <summary>Plan alerts · {alerts.rules?.filter(a=>a.planId===p.id&&!a.hit).length||0} armed</summary>
          <small>Each alert starts immediately and triggers once on a fresh IBKR quote, even without an entry fill. Independent alerts only. No orders.</small>
          {!alerts.enabled&&<p>{alerts.status==='loading'?'Checking feed…':'Background feed unavailable'}</p>}
          {['entry','stop','target'].map(level=>{
            const rule=alerts.rules?.find(a=>a.planId===p.id&&a.level===level);
            const long=p.side==='long';
            return <div key={level}><span>{level} · {(level==='entry')===long?'Ask':'Bid'} {(level==='target'?long:!long)?'≥':'≤'} ${p[level]}</span>
              <span>{rule?.state}</span>
              <button className="button secondary" disabled={busy||(!rule&&(!alerts.enabled||!p[level]))}
                onClick={()=>toggle(p,level,rule)}>{rule?'Remove':'Watch'} {level}</button>
            </div>;
          })}
        </details>
      </article>)}</div>}
  </section>;
}
