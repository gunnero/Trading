import {ReminderControls,EventPicker} from './MarketReminders';
import {usePortfolioPrivacy} from './PortfolioPrivacy';
import {marketDay,periodRange} from './data/calendar.mjs';
import {useFeed} from './Feeds';
import {useLevelAlerts} from './LevelAlerts';
import {useEffect,useState,createContext,useContext,lazy,Suspense} from 'react';
import {readView,writeView} from './useDeskView';
import {optionRequest,useOptions} from './useOptionChain';
import {chainClock,contractLabel} from './data/option-chain.mjs';
import {duplicate} from './data/alert-delivery.mjs';

const PortfolioPriceAlerts=lazy(()=>import('./PortfolioPriceAlerts'));
export const AlertContext=createContext(null);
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

function TriggerFields({rule={},remote}){
  return <>
    <label>Alert field<select name="field" defaultValue={rule.field||'bid'}>
      {Object.entries(fields).map(([key,title])=><option key={key} value={key}>{title}</option>)}
    </select></label>
    <label>Trigger when<select name="direction" defaultValue={rule.above===false?'below':'above'}>
      <option value="above">At or above</option><option value="below">At or below</option>
    </select></label>
    <label>Threshold <input name="target" type="number" required min="0" max="10000000" step="any" defaultValue={rule.target}/></label>
    {!remote&&<label>Require retest<select name="retest" defaultValue={rule.retest||''}>
      <option value="">None</option><option value="bullish">Bullish</option><option value="bearish">Bearish</option>
    </select></label>}
  </>;
}

function readCondition(form){
  const {field,direction,target,retest}=form.elements;
  return condition({field:field.value,above:direction.value==='above',target:target.valueAsNumber,retest:retest?.value});
}

function ContractPicker({busy,change,enabled,now}){
  const [selected,choose]=useState(''),[revision,reload]=useState(0);
  const raw=readView('trading-desk.pins.v1');
  const query=new URLSearchParams({choices:'1'});
  for(const p of Array.isArray(raw)?raw.slice(0,8):[])if(typeof p?.key==='string'&&p.key&&p.key.length<=128)query.append('pin',p.key);
  const feed=useOptions('alerts?'+query,revision,15000);
  const choices=(feed.choices||[]).filter(c=>c.expiry>=chainClock(now,c.symbol).first);
  const current=choices.find(c=>c.key===selected);
  return <>
    <small>Choose a verified contract in the current IBKR window or a saved pin. Browser rules require a visible chain and live quotes. Background rules require a separate feed. Both can trigger immediately.</small>
    <div className="record-line">
      <label>Contract<select value={current?.key||''} onChange={e=>choose(e.target.value)}>
        <option value="">Choose a verified contract</option>
        {choices.map(c=><option key={c.key} value={c.key}>{contractLabel(c)} · {c.expiry}{c.pin?' · Pin':''}</option>)}
      </select></label>
      <button type="button" className="text-button" onClick={()=>reload(v=>v+1)}>Refresh choices</button>
    </div>
    {!choices.length&&<p>{feed.status==='loading'?'Checking contracts…':feed.status==='error'?'Verified contracts unavailable.':'Open a chain or pin a contract to make it available here.'}</p>}
    {current&&<form key={current.key} onSubmit={e=>{
      e.preventDefault();
      const form=e.currentTarget;
      const {symbol,strike,right,key,listing,expiry,pin}=current;
      const rule={key,symbol,strike,right,expiry,pin,listing:listing||symbol,label:contractLabel(current)+' · '+expiry};
      change(rule,form.elements.background.checked,'add',readCondition(form)).then(ok=>{if(ok)choose('');});
    }}>
      <TriggerFields/>
      <ContractPresets/>
      <label><input name="background" type="checkbox" disabled={!enabled}/> Background monitoring</label>
      <button className="button secondary" disabled={busy}>Create contract rule</button>
      <small>Retest conditions require a healthy scan and visible chain. Spread is a percentage of the midpoint.</small>
    </form>}
  </>;
}

function PlanPicker({busy,change,enabled,now}){
  const data=useOptions('plans',0,60000);
  const [id,pick]=useState('');
  const plans=(data.plans||[]).filter(p=>p.expiry>=chainClock(now,p.symbol).first);
  const current=plans.find(p=>p.id===id);
  return <>
    <small>Watch an original saved premium on fresh IBKR quotes, independently of fills. Plan values remain unchanged. No orders are placed.</small>
    <label>Saved plan<select value={current?.id||''} onChange={e=>pick(e.target.value)}>
      <option value="">Choose a saved plan</option>
      {plans.map(p=><option value={p.id} key={p.id}>{contractLabel(p)} · {p.expiry} · {p.side} · {new Date(p.created).toLocaleString()}</option>)}
    </select></label>
    {!plans.length&&<p>{data.status==='loading'?'Checking plans…':data.plans?'No unexpired plans.':'Plans unavailable.'}</p>}
    {!enabled&&<p>Background feed unavailable.</p>}
    {current&&<div className="record-line">{['entry','stop','target'].map(level=>{
      const long=current.side==='long',field=(level==='entry')===long?'ask':'bid',above=level==='target'?long:!long;
      return <button className="text-button" key={level} disabled={busy||!enabled||!(current[level]>0)}
        onClick={()=>change({...current,field,above,target:current[level],level},true,'plan')}>
        Watch {level} · {field} {above?'≥':'≤'} ${current[level]}
      </button>;
    })}</div>}
  </>;
}

function AdditionalRules({setup,contracts,busy,change,now}){
  const {watchlist,calendar,listings}=useContext(AlertContext);
  const [events,openEvents]=useState(false),[plans,openPlans]=useState(false),[picker,openPicker]=useState(false);
  const earnings=useFeed('/api/earnings?'+new URLSearchParams(periodRange('upcoming',marketDay(now))),events);
  return <>
    <details onToggle={e=>openEvents(e.currentTarget.open)}><summary>Economic and earnings reminders</summary>
      <ReminderControls now={now}/>
      {events&&<EventPicker now={now} calendar={calendar} earnings={earnings} watchlist={watchlist}/>}
    </details>
    <PriceRules/>
    <details><summary>Opening ranges · {setup.feed?.ranges?.length??'Unavailable'}</summary>
      <small>After the opening range completes, watch one new 5-minute crossing through the regular close. Yahoo Finance bars may be delayed or missing.</small>
      <form onSubmit={e=>{
        e.preventDefault();
        const {listing,minutes}=e.currentTarget.elements;
        setup.change({action:'range-watch',listing:listing.value,minutes:Number(minutes.value)});
      }}>
        <label>Range listing<select name="listing" defaultValue="QQQ">
          {[...listings.keys()].map(key=><option key={key}>{key}</option>)}
        </select></label>
        <label>Period<select name="minutes">{[5,15,30].map(n=><option key={n} value={n}>{n} min</option>)}</select></label>
        <button className="text-button" disabled={!setup.feed?.ranges||setup.busy}>Watch range</button>
      </form>
      {setup.feed?.ranges?.map(r=><div className="record-line" key={r.id}>
        <strong>{r.listing} · {r.minutes}m · {r.date} · {r.hit?'Triggered':r.state}</strong>
        <button className="text-button" disabled={setup.busy} onClick={()=>setup.change({action:'range-remove',id:r.id})}>{r.hit?'Dismiss':'Remove'} range</button>
      </div>)}
    </details>
    <details onToggle={e=>openPicker(e.currentTarget.open)}><summary>Create a contract rule</summary>
      {picker&&<ContractPicker now={now} busy={busy} change={change} enabled={contracts.enabled}/>}
    </details>
    <details onToggle={e=>openPlans(e.currentTarget.open)}><summary>Watch a saved plan</summary>
      {plans&&<PlanPicker now={now} busy={busy} change={change} enabled={contracts.enabled}/>}
    </details>
  </>;
}

export function AlertRules({contracts,setup,refresh,now}){
  const local=useBrowserRules();
  const levels=useLevelAlerts();
  const [busy,wait]=useState(false),[message,say]=useState('');
  async function change(rule,remote,action,patch){
    if(busy)return false;
    wait(true);say('');
    try{
      const current=browserRules(),prior=current.find(r=>r.id===rule.id);
      if(['edit','add'].includes(action)&&!patch)throw Error('Check the alert condition.');
      if(remote&&patch?.retest)throw Error('Turn off background monitoring to require a retest.');
      const next={...rule,...patch};
      if(['edit','add','rearm','plan','resume'].includes(action)){
        const others=[...current,...contracts.rules||[]].filter(r=>action==='plan'||r.id!==rule.id);
        if(duplicate(others,next))throw Error('Already watching this condition.');
      }
      if(remote){
        const update=action==='plan'?{id:rule.id,level:rule.level}:action==='add'?{key:rule.key,pin:rule.pin}:{id:rule.id};
        await optionRequest('alerts',new AbortController().signal,{action:action==='edit'?'condition':action,...update,...patch});
        refresh();
      }else{
        if(action!=='add'&&(!prior||action!=='remove'&&!!prior.hit!==(action==='rearm')))throw Error('The alert changed. Check its current state.');
        const list=current.filter(r=>r!==prior);
        if(action!=='remove'){
          if(list.length>=12)throw Error('Remove a browser rule first.');
          if(action==='add'||action==='edit'||action==='rearm'){
            if(next.expiry<chainClock(Date.now(),next.symbol).first)throw Error('This contract has expired.');
            list.push({...next,id:crypto.randomUUID(),hit:false,paused:action==='edit'&&prior.paused===true});
          }else list.push({...prior,paused:action==='pause'});
        }
        if(!saveBrowserRules(list))throw Error('Browser storage unavailable.');
      }
      say('Alert updated.');return true;
    }catch(error){say(error.message);return false;}
    finally{wait(false);}
  }
  const archive=readView('desk.alert.archive');
  return <div className="alert-rules">
    <div className="record-line">{levels.button}<span>Nearby supply and demand appear under the bell on Overview and Options Chain.</span></div>
    <AdditionalRules now={now} contracts={contracts} setup={setup} busy={busy} change={change}/>
    {message&&<p role="status">{message}</p>}
    {setup.error&&<p role="alert">{setup.error}</p>}
    <p>Editing or resuming can trigger an alert immediately. Plan thresholds come from the saved plan.</p>
    {[[true,contracts.rules],[false,local]].map(([remote,rules])=><details key={String(remote)}>
      <summary>{remote?'Background':'Browser'} contract rules · {rules?.length??'Unavailable'}</summary>
      {rules?.map(rule=>{
        const expired=rule.symbol&&rule.expiry<chainClock(Date.now(),rule.symbol).first;
        return <div key={rule.id}>
          <strong>{describe(rule)}</strong>
          <p>{remote?rule.state:expired?'Expired':rule.hit?'Triggered':rule.paused?'Paused by owner':'Requires visible chain and live quotes'}</p>
          <div className="record-line">
            {!expired&&rule.hit&&<button className="text-button" disabled={busy} onClick={()=>change(rule,remote,'rearm')}>Rearm rule</button>}
            {!expired&&!rule.hit&&<>
              <button className="text-button" disabled={busy} onClick={()=>change(rule,remote,rule.paused?'resume':'pause')}>{rule.paused?'Resume':'Pause'} rule</button>
              {!rule.planId&&<form onSubmit={e=>{e.preventDefault();change(rule,remote,'edit',readCondition(e.currentTarget));}}>
                <TriggerFields rule={rule} remote={remote}/>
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
  </div>;
}

function PriceRules(){
  const privacy=usePortfolioPrivacy();
  const [open,show]=useState(false);
  return <details onToggle={event=>show(event.currentTarget.open)}>
    <summary>Portfolio price rules</summary>
    {open&&(privacy.privateMode?<p>Hidden by portfolio privacy settings.</p>:
      <Suspense fallback={<p>Loading price rules…</p>}><PortfolioPriceAlerts embedded/></Suspense>)}
  </details>;
}
