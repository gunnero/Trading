import {browserRules as saved,saveBrowserRules,ContractPresets,localRuleKey as storage} from './AlertRules';
import {deviceNotice} from './device-notices';
import {allowedSetup,duplicate} from './data/alert-delivery.mjs';
import {alertTarget} from './data/desk-inbox.mjs';
import {useEffect,useState} from 'react';
import {optionRequest} from './useOptionChain';
import {useDisplayTime} from './DisplayTime';
import {Modal} from './DeskModal';
import {readView,writeView} from './useDeskView';
import {chainClock,contractLabel,quoteState,spread} from './data/option-chain.mjs';

const fields={bid:'Bid ($)',ask:'Ask ($)',spread:'Spread (% of midpoint)'};
const historyKey='trading-desk.contract-history.v1';
function localHistory(){
  const items=readView(historyKey);
  return Array.isArray(items)?items.filter(a=>a?.id&&typeof a.key==='string'&&Number.isFinite(a.hit?.value)&&Number.isFinite(a.hit.at)).slice(0,100):[];
}
const describe=a=>(a.retest?a.retest+' retest + ':'')+a.label+' · '+fields[a.field]+(a.above?' ≥ ':' ≤ ')+a.target;

export function ContractAlerts({setup,listings,onOpen,remote,reload,active,rows,clock,now}){
  const [alerts,set]=useState(saved),[show,open]=useState(false),[newHits,notify]=useState([]);
  const [past,showPast]=useState(false),[local,remember]=useState(localHistory);
  const [warning,warn]=useState(false);
  const [busy,wait]=useState(false),[error,report]=useState('');
  const background=remote.rules||[];
  const {journalStamp,zoneLabel}=useDisplayTime();
  const [dismissed,dismiss]=useState(()=>readView('trading-desk.alerts-seen.v1')||[]);
  const history=[...local,...(remote.history||background.filter(a=>a.hit)).map(a=>({...a,remote:true}))]
    .sort((a,b)=>b.hit.at-a.hit.at);
  const unseen=background.filter(a=>a.hit&&!dismissed.includes?.(a.id));
  async function submit(action){
    if(busy)return false;
    wait(true);report('');
    try{
      await optionRequest('alerts',new AbortController().signal,action);
      reload(n=>n+1);return true;
    }catch(e){report(e.message);return false;}
    finally{wait(false);}
  }
  const row=a=>rows.find(c=>c.key===a.key&&(c.listing||c.symbol)===a.listing);
  function save(items){
    set(items);
    warn(!saveBrowserRules(items));
  }
  useEffect(()=>{
    const sync=e=>{if(!e.key||e.key===storage)set(saved());if(e.key===historyKey)remember(localHistory());};
    window.addEventListener('storage',sync);
    window.addEventListener('desk:contract-rules',sync);
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('desk:contract-rules',sync);};
  },[]);
  useEffect(()=>{
    if(document.hidden||!alerts.length)return;
    const hits=alerts.filter(a=>{
      const leg=row(a);
      if(a.paused||a.hit||!allowedSetup(a,setup?.error?null:setup?.feed,now)||quoteState(leg,clock,now)!=='Live')return false;
      const value=a.field==='spread'?spread(leg).percent:leg[a.field];
      return a.above?value>=a.target:value<=a.target;
    });
    if(!hits.length)return;
    const events=hits.map(a=>{
      const leg=row(a);
      return {...a,symbol:leg.symbol,expiry:leg.expiry,strike:leg.strike,right:leg.right,hit:{at:now,bid:leg.bid,ask:leg.ask,
        value:a.field==='spread'?spread(leg).percent:leg[a.field]}};
    });
    const records=[...events,...localHistory().filter(a=>!events.some(e=>e.id===a.id))].slice(0,100);
    remember(records);writeView(historyKey,records);
    for(const event of events)deviceNotice('contracts',event.id,'Contract condition met',event.hit.at);
    notify(old=>[...hits,...old].slice(0,12));
    save(alerts.map(a=>events.find(e=>a.id===e.id)||a));
  },[alerts,rows,clock,now,setup?.feed,setup?.error]);
  useEffect(()=>{
    const remaining=alerts.filter(a=>!a.expiry||!a.symbol||a.expiry>=chainClock(now,a.symbol).first);
    if(remaining.length!==alerts.length){
      const archived=readView('desk.alert.archive');
      writeView('desk.alert.archive',[...alerts.filter(a=>!remaining.includes(a)),...Array.isArray(archived)?archived:[]].slice(0,100));
      save(remaining);
    }
  },[now,alerts]);
  async function add(event){
    event.preventDefault();
    const element=event.currentTarget,form=new FormData(element);
    const rule={id:crypto.randomUUID(),key:active.key,listing:active.listing||active.symbol,
      symbol:active.symbol,expiry:active.expiry,retest:form.get('retest'),label:contractLabel(active)+' · '+active.expiry,field:form.get('field'),above:form.get('direction')==='above',target:Number(form.get('target'))};
    report('');
    if(rule.retest&&form.has('background')){report('Combined alerts need the visible chain. Turn off background monitoring.');return;}
    if(duplicate([...alerts,...background],rule)){report('Already watching this condition.');return;}
    if(form.has('template'))writeView('desk.alert.template',{field:rule.field,above:rule.above,target:rule.target,retest:rule.retest});
    if(form.has('background')){
      if(!await submit({action:'add',key:rule.key,field:rule.field,above:rule.above,target:rule.target}))return;
    }else if(alerts.length<12)save([...alerts,rule]);
    else{report('Remove a browser alert first.');return;}
    element.reset();
  }
  async function rearm(a){
    report('');
    if(a.remote){
      if(!await submit({action:'rearm',id:a.id}))return;
    }else{
      const rest=alerts.filter(item=>item.id!==a.id);
      if(rest.length>=12||duplicate([...rest,...background],a)){
        report('Already watching or alert limit reached.');return;
      }
      save([...rest,{...a,hit:false,id:crypto.randomUUID()}]);
    }
    showPast(false);
  }
  useEffect(()=>{
    for(const rule of background)if(rule.hit)deviceNotice('contracts',rule.id,'Background contract condition met',rule.hit.at);
  },[remote.rules]);
  const pending=newHits.filter(h=>alerts.some(a=>a.id===h.id&&a.hit));
  function jump(a){
    const target=alertTarget(a,listings,now);
    return target.reason?<small>{target.reason}</small>:<button type="button" className="text-button" onClick={()=>{open(false);onOpen(target);}}>Open contract</button>;
  }
  const total=alerts.length+background.length;
  return <>
    <button className="oc-date" onClick={()=>{showPast(false);open(true);}}>Contract alerts{total?' · '+total:''}</button>
    {show&&<Modal title="Contract alerts" onClose={()=>open(false)}>
      <div className="oc-calc">
        <small>Browser alerts watch this visible window only. Background alerts use a separate IBKR feed during market hours and appear here on return. A condition already met can trigger immediately.</small>
        <div className="oc-switch">
          <button aria-pressed={!past} onClick={()=>showPast(false)}>Rules</button>
          <button aria-pressed={past} onClick={()=>showPast(true)}>Alert history · {history.length}</button>
        </div>
        {error&&<p role="alert">{error}</p>}
        {past?<section aria-label="Alert history" className="oc-alert-log">
          <small>Latest 100 triggers per source. A gap in monitoring cannot confirm a missed price crossing.</small>
          {!history.length&&<p>No recorded triggers yet.</p>}
          {history.map(a=><article key={a.id}>
            <strong>{describe(a)}</strong> {jump(a)}
            <small>{journalStamp(a.hit.at)} {zoneLabel} · {a.remote?'Background':'Browser'}
              {unseen.some(item=>item.id===a.id)&&' · Unread'}</small>
            <div className="oc-line">
              <span>Observed {a.field==='spread'?a.hit.value.toFixed(2)+'%':'$'+a.hit.value.toFixed(2)}
                {Number.isFinite(a.hit.bid)&&Number.isFinite(a.hit.ask)&&' · Bid '+a.hit.bid.toFixed(2)+' / Ask '+a.hit.ask.toFixed(2)}</span>
              {a.expiry<chainClock(now,a.symbol).first?<small>Expired</small>:
                <button className="oc-date" disabled={busy} onClick={()=>rearm(a)}>Rearm</button>}
            </div>
          </article>)}
        </section>:<>
        {active?<form className="oc-alert-form" key={active.key} onSubmit={add}>
          <strong>{contractLabel(active)} · {active.expiry}</strong>
          <select name="field" aria-label="Alert field">{Object.entries(fields).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
          <select name="direction" aria-label="Trigger when"><option value="above">At or above</option><option value="below">At or below</option></select>
          <label>Threshold<input type="number" name="target" required min="0" step="any"/></label>
          <label>Require retest <select name="retest"><option value="">None</option><option value="bullish">Bullish</option><option value="bearish">Bearish</option></select></label>
          <small>Combined rules need a healthy setup scan and an intact confirmation in the last 3 minutes on this listing. Browser rules expire with the contract.</small>
          <ContractPresets/>
          <label><input type="checkbox" name="template"/> Save as my template</label>
          <button type="button" className="text-button" onClick={e=>{
            const values=readView('desk.alert.template');
            if(!values){report('Save a template when adding a rule first.');return;}
            const fields=e.currentTarget.form.elements;
            fields.field.value=values.field;fields.direction.value=values.above?'above':'below';
            fields.target.value=values.target;fields.retest.value=values.retest||'';
          }}>Use template</button>
          <label><input type="checkbox" name="background" disabled={!remote.enabled}/> Watch in background</label>
          <button className="button primary" disabled={busy}>Add alert</button>
        </form>:<p>Select a contract to add an alert.</p>}

        {(remote.enabled===false||remote.status==='error')&&<p>Background feed unavailable.</p>}
        {background.map(a=><div key={a.id} className="oc-line">
          <div>{describe(a)}<br/><strong>Background · {a.state}</strong>
            {a.hit&&<small> · {journalStamp(a.hit.at)} {zoneLabel} · {a.hit.value.toFixed(3)}</small>}</div>
          <button className="text-button" disabled={busy} onClick={()=>submit({action:'remove',id:a.id})}>Remove background alert</button>
        </div>)}
        {Array.isArray(readView('desk.alert.archive'))&&<details><summary>Expired browser rules</summary>{readView('desk.alert.archive').map(a=><p key={a.id}>{describe(a)}</p>)}</details>}
        {warning&&<small>Browser storage unavailable. Alerts are temporary.</small>}
        {alerts.map(a=>{
          const state=row(a)?quoteState(row(a),clock,now):'Outside window';
          return <div key={a.id} className="oc-line">
            <div>{describe(a)}<br/><strong className={a.hit?'amber':''}>{a.hit?'Triggered':a.paused?'Paused by owner':state==='Live'?allowedSetup(a,setup?.error?null:setup?.feed,now)?'Watching':'Waiting for verified retest':'Paused · '+state}</strong></div>
            <button className="text-button" onClick={()=>save(alerts.filter(item=>item.id!==a.id))}>Remove alert</button>
          </div>;
        })}
        </>}
      </div>
    </Modal>}
    {!!(pending.length+unseen.length)&&!show&&<aside className="oc-volume-alert oc-threshold" role="alert">
      <div className="oc-line"><strong>Contract alert</strong><button onClick={()=>{
        notify([]);
        const ids=background.filter(a=>a.hit).map(a=>a.id);
        dismiss(ids);writeView('trading-desk.alerts-seen.v1',ids);
      }}>Dismiss</button></div>
      {unseen.map(a=><p key={a.id}>{describe(a)} · Background · {journalStamp(a.hit.at)} {zoneLabel} {jump(a)}</p>)}
      {pending.map(a=><p key={a.id}>{describe(a)} {jump(a)}</p>)}
    </aside>}
  </>;
}
