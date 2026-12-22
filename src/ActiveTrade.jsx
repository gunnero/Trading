import {TradeWorkspace,useThresholds} from './TradeWorkspace';
import {visiblePoll} from './visiblePoll';
import {useEffect,useState} from 'react';
import {CaretDown,CaretUp,X} from '@phosphor-icons/react';
import {PersonalReminders} from './PersonalReminders';
import {AddTradeNote} from './TradeNotes';
import {useBriefSource} from './ReturnBrief';
import {TradeUpdates,useTradeUpdates} from './TradeUpdates';
import {readSession,saveSession} from './desk-session';
import {chainClock,contractLabel,quoteState} from './data/option-chain.mjs';
import {PremiumDrivers} from './PremiumDrivers';
import {contractDelta,contractSource,contractSnapshot,sameContract} from './data/desk-contract.mjs';
import {optionListings} from './data/option-listings.mjs';
import {activeMark} from './data/active-trade.mjs';
import {setupChecklist} from './data/setup-checklist.mjs';
import {useStockSetup} from './useStockSetup';
import {useDisplayTime} from './DisplayTime';
import {optionRequest,useOptions} from './useOptionChain';
import './active-trade.css';

const money=n=>Number.isFinite(n)?n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:3}):'—';
const pct=n=>Number.isFinite(n)?n.toFixed(2)+'%':'—';
export function useActiveTrade(){
  const [active,set]=useState();
  useEffect(()=>{
    let mounted=true;
    readSession('active').then(saved=>{
      if(mounted&&saved?.key&&contractSource(saved))set(old=>old===undefined?saved:old);
    });
    return ()=>{mounted=false;};
  },[]);
  return [active,value=>{set(value);void saveSession('active',value);}];
}

export function ActiveTrade({focused,briefSource,item,track,watchlist,sheet,interval,open,navigate,ask}){
  const {clockTime,journalStamp,zoneLabel}=useDisplayTime();
  const normalSize=useState(false),focusSize=useState(true);
  const [mini,minimize]=focused?focusSize:normalSize;
  const [choice,choose]=useState(''),[verified,register]=useState(0);
  const [now,setTime]=useState(Date.now);
  const marketKey=item.listing||item.symbol,entry=optionListings(watchlist).get(marketKey);
  const clock=chainClock(now,item.symbol);
  const eligible=!!entry&&item.expiry>=clock.first;
  useEffect(()=>visiblePoll(()=>setTime(Date.now()),1000),[]);
  useEffect(()=>{
    if(!eligible)return;
    const abort=new AbortController();
    optionRequest('pins',abort.signal,{key:item.key}).then(()=>register(1)).catch(()=>{});
    return ()=>abort.abort();
  },[item.key,eligible]);
  const key=encodeURIComponent(item.key);
  const feed=useOptions(eligible?'pins?key='+key:null,verified,3000);
  const ledger=useOptions(eligible?'plans?active='+key:null,verified,15000);
  const leg=sameContract(item,feed.pins?.[0])?feed.pins[0]:null;
  useBriefSource(briefSource,leg,item.premiumFrame,entry);
  const snapshot=leg&&contractSnapshot(leg,item.premiumFrame,now);
  const setup=useStockSetup(entry||{symbol:item.symbol},sheet,interval,eligible);
  const checks=setupChecklist(setup,leg,clock,now).slice(0,4);
  const plans=ledger.plans?.filter(p=>sameContract(p,item))||[],lots=ledger.lots||[];
  const plan=plans.find(p=>p.id===choice),lot=lots.find(l=>l.id===choice);
  const basis=plan||lot;
  const {quote,mid,gross,percent}=activeMark(snapshot,item,basis);
  const [expanded,expand]=useState(false);
  const thresholds=useThresholds(item,leg,now,setup.stage);
  const updates=useTradeUpdates(quote?snapshot:null,setup,checks,now);
  const status=!entry?'Listing unavailable':!eligible?'Expired':quote?'Live':leg?.reason||feed.pins?.[0]?.reason||quoteState(leg,clock,now);
  const fields=[[lot?'Fill':plan?'Plan entry':'Entry',money(basis?.entry)],['Premium mid',money(mid)],
    [lot?'Est. gross P/L':'Plan move',pct(percent)],['Stop',money(plan?.stop)],['Target',money(plan?.target)],['Spread',pct(quote?.['Spread %'])]];
  function reopen(){
    minimize(true);
    open({marketKey,expiry:item.expiry,center:item.strike,selected:item.key,frame:item.premiumFrame});
  }
  return <>
    {expanded&&<TradeWorkspace {...{item,leg,now,watchlist,thresholds}} onClose={()=>expand(false)}/>}
    <aside aria-label="Active trade" className={'active-trade'+(mini?' is-mini':'')}>
    <header>
      <button aria-expanded={!mini} onClick={()=>minimize(!mini)} aria-label={mini?'Expand active trade':'Minimize active trade'}>
        {mini?<CaretUp/>:<CaretDown/>}<strong>{contractLabel(item)}</strong>
        <small data-tone={quote?'pass':''}>{status}</small>{mini&&quote&&<b>{money(mid)}</b>}
      </button>
      <button aria-label="Stop tracking contract" title="Stop tracking contract" onClick={()=>track(null)}><X size={17}/></button>
    </header>
    <div role="status" className="at-signal">{updates.updates.length>0&&
      <span>{mini?updates.updates[0].text:'Ask DESK · '+updates.updates.length+' new'}</span>}</div>
    {thresholds.warnings.length>0&&<div className="at-threshold amber" role="status">{thresholds.warnings.join(' · ')}</div>}
    <PersonalReminders item={item} checks={checks} setup={setup} basis={basis} day={clock.today}
      live={!!quote} verified={eligible&&(verified||leg)} mini={mini}/>
    {!mini&&<div className="at-body">
      <small>{item.expiry} · IBKR {quote?clockTime(Math.min(leg.bidAt,leg.askAt),true)+' '+zoneLabel:''} · Underlying model {money(quote?.Underlying)}</small>
      <select aria-label="Trade basis" value={basis?.id||''} onChange={e=>choose(e.target.value)}>
        <option value="">Watch only · Choose a plan or fill</option>
        {plans.map(p=><option key={p.id} value={p.id}>Plan · {p.side} × {p.quantity} at {money(p.entry)} · {journalStamp(p.created)}</option>)}
        {lots.map(l=><option key={l.id} value={l.id}>Flex · {l.account} · {l.side} × {l.quantity} at {money(l.entry)} · {journalStamp(l.entryAt)}</option>)}
      </select>
      <dl>{fields.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {basis&&<small>{lot?'Open at last Flex sync · '+(ledger.lastSync?journalStamp(ledger.lastSync):'time unknown'):'Hypothetical plan'} · {money(gross)} at mid before fees. {lot?'Position may have changed.':'No fill assumed.'}</small>}
      {ledger.status==='error'&&<small>Plans and fills unavailable. Reopen the contract to verify.</small>}
      <div className="at-checks">{checks.map(c=><span key={c.name} data-tone={c.tone}>{c.name} · {c.label}</span>)}</div>
      {quote&&<PremiumDrivers drivers={contractDelta(item,snapshot)?.drivers}/>}
      <TradeUpdates feed={updates}/>
      <div className="at-actions">
        <button className="button secondary" onClick={()=>expand(true)}>Active trades</button>
        {ask&&eligible&&<button className="button primary" onClick={()=>{minimize(true);ask(quote?snapshot:item);}}>Ask DESK</button>}
        {eligible&&<AddTradeNote item={item}/>}
        {eligible&&<button className="text-button" onClick={reopen}>Open chain</button>}
        <button className="text-button" onClick={()=>{minimize(true);navigate('journal/plans');}}>View plans</button>
      </div>
    </div>}
  </aside></>;
}
