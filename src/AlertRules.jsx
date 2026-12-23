import {ReminderControls} from './MarketReminders';
import {usePortfolioPrivacy} from './PortfolioPrivacy';
import {activityRequest} from './PortfolioNotifications';
import {useLevelAlerts} from './LevelAlerts';
import {useEffect,useState} from 'react';
import {readView,writeView} from './useDeskView';
import {optionRequest} from './useOptionChain';
import {chainClock} from './data/option-chain.mjs';
import {duplicate} from './data/alert-delivery.mjs';

export const localRuleKey='trading-desk.contract-alerts.v1';
const fields={bid:'Bid ($)',ask:'Ask ($)',spread:'Spread (%)'};
const describe=a=>[a.label,a.retest&&a.retest+' retest',fields[a.field]+' '+(a.above?'≥':'≤')+' '+a.target].filter(Boolean).join(' · ');
export function browserRules(){
  const raw=readView(localRuleKey);
  return Array.isArray(raw)?raw.filter(a=>typeof a?.id==='string'&&typeof a.key==='string'&&typeof a.label==='string'&&
    Number.isFinite(a.target)&&a.target>=0&&Object.hasOwn(fields,a.field)&&typeof a.above==='boolean').slice(0,12):[];
}
export function saveBrowserRules(items){
  writeView(localRuleKey,items);
  if(JSON.stringify(readView(localRuleKey))!==JSON.stringify(items))return false;
  window.dispatchEvent(new Event('desk:contract-rules'));
  return true;
}
export function useBrowserRules(){
  const [rules,set]=useState(browserRules);
  useEffect(()=>{
    const sync=e=>{if(!e.key||e.key===localRuleKey)set(browserRules());};
    window.addEventListener('storage',sync);
    window.addEventListener('desk:contract-rules',sync);
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('desk:contract-rules',sync);};
  },[]);
  return rules;
}

// Store only the chosen form fields. Enabling notifications or granting
// background access always requires a separate action.
export function AlertPresets({kind,capture,apply}){
  const key='desk.alert.presets.'+kind;
  const [rows,set]=useState(()=>{
    const items=readView(key);
    return Array.isArray(items)?items.filter(r=>typeof r?.name==='string'&&r.name.length<=40&&r.values&&typeof r.values==='object').slice(0,10):[];
  });
  const [name,rename]=useState(''),[notice,say]=useState('');
  const save=next=>{
    writeView(key,next);
    if(JSON.stringify(readView(key))!==JSON.stringify(next))return say('Template storage unavailable.');
    set(next);rename('');say('Templates updated in this browser.');
  };
  return <details className="alert-presets">
    <summary>{kind} templates · {rows.length}</summary>
    <div className="record-line">
      <label>Template name <input maxLength={40} value={name} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} onChange={e=>rename(e.target.value)}/></label>
      <button type="button" className="text-button" disabled={!name.trim()} onClick={e=>{
        const values=capture(e.currentTarget.form);
        if(!values)return say('Choose a valid condition first.');
        if(rows.some(r=>r.name===name.trim()))return say('Choose a new template name.');
        if(rows.length>=10)return say('Remove a template first.');
        save([...rows,{name:name.trim(),values}]);
      }}>Save current settings</button>
    </div>
    {rows.map((r,i)=><div key={i} className="record-line"><strong>{r.name}</strong>
      <button className="text-button" type="button" onClick={e=>say(apply(r.values,e.currentTarget.form)?'Template applied.':'Invalid template.')}>Apply</button>
      <button className="text-button" type="button" onClick={()=>save(rows.filter(row=>row!==r))}>Remove template</button></div>)}
    {notice&&<p role="status">{notice}</p>}
  </details>;
}

function condition(values){
  if(!Object.hasOwn(fields,values.field)||typeof values.above!=='boolean'||!Number.isFinite(values.target)||
    values.target<0||values.target>10000000||!['','bullish','bearish'].includes(values.retest||''))return null;
  return {field:values.field,above:values.above,target:values.target,retest:values.retest||''};
}

export function ContractPresets(){
  return <AlertPresets kind="Contract" capture={form=>{
    const {field,direction,target,retest}=form.elements;
    return condition({field:field.value,above:direction.value==='above',target:target.valueAsNumber,retest:retest.value});
  }} apply={(values,form)=>{
    const saved=condition(values);
    if(!saved)return false;
    const {field,direction,target,retest,background}=form.elements;
    field.value=saved.field;direction.value=saved.above?'above':'below';
    target.value=saved.target;retest.value=saved.retest;
    background.checked=false;
    return true;
  }}/>;
}

export function AlertRules({contracts,setup,refresh,now}){
  const local=useBrowserRules();
  const levels=useLevelAlerts();
  const [busy,wait]=useState(false),[message,say]=useState('');
  async function change(rule,remote,action,target){
    if(busy)return;
    wait(true);say('');
    try{
      if(remote){
        await optionRequest('alerts',new AbortController().signal,{action,id:rule.id,target});
        refresh();
      }else{
        const current=browserRules();
        const prior=current.find(r=>r.id===rule.id);
        if(!prior||action!=='remove'&&prior.hit)throw Error('The alert changed. Check its current state.');
        const next=current.filter(r=>r!==prior);
        if(action!=='remove'){
          const updated=action==='edit'?{...prior,target,id:crypto.randomUUID()}:{...prior,paused:action==='pause'};
          if(duplicate([...next,...contracts.rules||[]],updated))throw Error('Already watching this condition.');
          next.push(updated);
        }
        if(!saveBrowserRules(next))throw Error('Browser storage unavailable.');
      }
      say('Alert updated.');
    }catch(error){say(error.message);}
    finally{wait(false);}
  }
  const archive=readView('desk.alert.archive');
  return <div className="alert-rules">
    <div className="record-line">{levels.button}<span>Overview and Options Chain · near supply or demand</span></div>
    <details><summary>Economic and earnings reminders</summary><ReminderControls now={now}/></details>
    <PriceRules/>
    <p>Editing or resuming can trigger an alert immediately. Plan thresholds come from the saved plan.</p>
    {[[true,contracts.rules],[false,local]].map(([remote,rules])=><details key={String(remote)}>
      <summary>{remote?'Background':'Browser'} contract rules · {rules?.length??'Unavailable'}</summary>
      {rules?.map(rule=>{
        const expired=rule.symbol&&rule.expiry<chainClock(Date.now(),rule.symbol).first;
        return <div key={rule.id}>
          <strong>{describe(rule)}</strong>
          <p>{remote?rule.state:expired?'Expired':rule.hit?'Triggered':rule.paused?'Paused by owner':'Requires visible chain and live quotes'}</p>
          <div className="record-line">
            {!expired&&!rule.hit&&<>
              <button className="text-button" disabled={busy} onClick={()=>change(rule,remote,rule.paused?'resume':'pause')}>{rule.paused?'Resume':'Pause'} rule</button>
              {!rule.planId&&<form onSubmit={e=>{e.preventDefault();change(rule,remote,'edit',e.currentTarget.elements.target.valueAsNumber);}}>
                <label>Threshold <input name="target" type="number" required min="0" max="10000000" step="any" defaultValue={rule.target}/></label>
                <button className="text-button" disabled={busy}>Update threshold</button>
              </form>}
            </>}
            <button className="text-button" disabled={busy} onClick={()=>change(rule,remote,'remove')}>Remove rule</button>
          </div>
        </div>;
      })}
    </details>)}
    <details><summary>Expired contract rules</summary>
      {[[contracts.archive,'Background'],[archive,'Browser']].map(([list,label])=>Array.isArray(list)&&list.map(item=>
        item?.id&&typeof item.label==='string'?<p key={item.id}>{label} · {describe(item)}</p>:null))}
      <small>Latest 100 archived rules per source. Trigger history is separate.</small>
    </details>
    <details><summary>Opening ranges · {setup.feed?.ranges?.length??'Unavailable'}</summary>
      {setup.feed?.ranges?.map(r=><div className="record-line" key={r.id}>
        <strong>{r.listing} · {r.minutes}m · {r.date} · {r.hit?'Triggered':r.state}</strong>
        <button className="text-button" disabled={setup.busy} onClick={()=>setup.change({action:'range-remove',id:r.id})}>{r.hit?'Dismiss':'Remove'} range</button>
      </div>)}
    </details>
    {message&&<p role="status">{message}</p>}
    {setup.error&&<p role="alert">{setup.error}</p>}
  </div>;
}

// Load portfolio data only when this section is explicitly opened. The
// dedicated portfolio form still owns account selection and trigger editing.
function PriceRules(){
  const privacy=usePortfolioPrivacy();
  const [open,show]=useState(false);
  return <details onToggle={event=>show(event.currentTarget.open)}>
    <summary>Portfolio price rules</summary>
    {open&&(privacy.privateMode?<p>Hidden by portfolio privacy settings.</p>:<AccountRules/>)}
  </details>;
}

function AccountRules(){
  const [rules,set]=useState(null),[busy,wait]=useState(false),[error,report]=useState('');
  useEffect(()=>{
    const life=new AbortController();
    activityRequest('insights/alerts',undefined,AbortSignal.any([life.signal,AbortSignal.timeout(15000)]))
      .then(data=>{if(!life.signal.aborted)set(data.rules||[]);})
      .catch(()=>{if(!life.signal.aborted)report('Portfolio alerts unavailable.');});
    return ()=>life.abort();
  },[]);
  async function change(rule){
    if(busy)return;
    wait(true);report('');
    try{
      const data=await activityRequest('insights/alerts',{id:rule.id,revision:rule.revision,action:rule.enabled?'pause':'arm'});
      if(!Array.isArray(data.rules))throw Error();
      set(data.rules);
    }catch{report('Could not update the rule. Reopen portfolio price rules to check its status.');}
    finally{wait(false);}
  }
  return <>
    <small>Arming a rule resets its reference price. Editing a trigger requires the portfolio page.</small>
    {error?<p role="alert">{error}</p>:!rules?<p>Checking price alerts…</p>:!rules.length&&<p>No price rules.</p>}
    {rules?.map(r=><div className="record-line" key={r.id}>
      <strong>{r.listing} · {r.mode==='zone'?r.low+'–'+r.high:r.mode+' '+r.price} {r.currency}</strong>
      <span>{r.accountLabel} {r.environment==='demo'&&' · Demo'} · {!r.connected?'Disconnected':r.firedAt?'Triggered':r.enabled?r.error?'Check source':'Enabled':'Paused'}</span>
      <button className="text-button" disabled={busy||!!error||!r.connected&&!r.enabled} onClick={()=>change(r)}>{r.enabled?'Pause':'Arm'} price rule</button>
    </div>)}
  </>;
}
