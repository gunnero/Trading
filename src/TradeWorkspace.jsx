import {deviceNotice} from './device-notices';
import {useBrowserRules} from './AlertRules';
import {PositionMonitor} from './PositionMonitor';
import {useEffect,useState} from 'react';
import {Modal} from './DeskModal';
import {RiskOverview} from './SidebarRisk';
import {useDisplayTime} from './DisplayTime';
import {optionRequest,useOptions} from './useOptionChain';
import {readSession,saveSession} from './desk-session';
import {readView} from './useDeskView';
import {validDay} from './data/calendar.mjs';
import {optionListings} from './data/option-listings.mjs';
import {chainClock,quoteState,spread,contractLabel} from './data/option-chain.mjs';
import {tradingDay} from './data/market-session.mjs';
import {monitoringWarnings,summarizeLots} from './data/position-review.mjs';

const usd=n=>Number.isFinite(n)?n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4}):'—';
const elapsed=ms=>Number.isFinite(ms)&&ms>=0?Math.floor(ms/3600000)+'h '+Math.floor(ms/60000)%60+'m':'—';
const fields={high:'Mid ≥ $',low:'Mid ≤ $',width:'Width ≥ %',size:'Bid or ask size <',minutes:'Minutes watched'};
export function useThresholds(item,leg,now,stage){
  const key='thresholds-'+item.key;
  const [rules,set]=useState(null);
  useEffect(()=>{
    let live=true;
    readSession(key).then(data=>{if(live)set(data||{});});
    return ()=>{live=false;};
  },[key]);
  const quote=quoteState(leg,chainClock(now,item.symbol),now)==='Live'?spread(leg):null;
  const size=quote&&[leg.askSizeAt,leg.bidSizeAt].every(t=>t>=now-15000&&t<=now+1000)?Math.min(leg.askSize,leg.bidSize):null;
  return {rules,stage,change(next){set(next);void saveSession(key,next);},
    warnings:monitoringWarnings(rules||{},{mid:quote?.mid,width:quote?.percent,size,minutes:(now-item.at)/60000,setup:stage})};
}

export function TradeWorkspace({item,watchlist,leg,now,thresholds,onClose}){
  const {rules,stage,change,warnings}=thresholds;
  const {journalStamp,clockTime,zoneLabel}=useDisplayTime();
  const [compact,monitor]=useState(()=>matchMedia('(max-width: 700px)').matches);
  const browser=useBrowserRules();
  const alerts=useOptions(compact?'alerts':null,0,5000);
  useEffect(()=>{
    for(const rule of alerts.rules||[])if(rule.hit)deviceNotice('contracts',rule.id,'Background contract condition met',rule.hit.at);
  },[alerts.rules]);
  const [privateView,hide]=useState(false),[revision,reload]=useState(0),[busy,wait]=useState(false),[error,report]=useState('');
  const [saved]=useState(()=>readView('trading-desk.pins.v1'));
  const listings=optionListings(watchlist);
  const others=(Array.isArray(saved)?saved:[]).filter(p=>p&&p.key!==item.key&&typeof p.key==='string'&&p.key.length<=128&&
    p.symbol&&listings.get(p.marketKey)?.symbol===p.symbol&&validDay(p.expiry)&&p.expiry>=chainClock(now,p.symbol).first&&
    ['C','P'].includes(p.right)&&p.strike>0&&Number.isFinite(p.strike)).slice(0,7);
  const items=[item,...others];
  const pins=useOptions(others.length?'pins?'+new URLSearchParams(others.map(p=>['key',p.key])):null,0,3000);
  const history=useOptions(!compact&&!privateView?'plans?'+new URLSearchParams(items.map(p=>['monitor',p.key])):null,revision,15000);
  async function associate(key,tradeId,planId){
    wait(true);report('');
    try{
      await optionRequest('plans',new AbortController().signal,{action:'associate',key,tradeId,planId:planId||null});
      reload(x=>x+1);
    }catch(e){report(e.message);}finally{wait(false);}
  }
  function close(){
    if(!privateView||window.confirm('Leave private view and show the desk?'))onClose();
  }
  return <Modal title="Active trades" subtitle="Active contract and up to seven other pins" wide className={'trade-workspace'+(privateView?' private-monitor':'')} onClose={close}>
    <div className={'trade-overview'+(compact?' compact-monitor':'')}>
      <div className="monitor-actions">
        <button className="button secondary" aria-pressed={compact} onClick={()=>monitor(!compact)}>{compact?'Full workspace':'Compact monitor'}</button>
        <button className="button secondary"  aria-pressed={privateView} onClick={()=>hide(!privateView)}>{privateView?compact?'Show alerts':'Show positions':'Private view'}</button>
      </div>
      {compact?<small>IBKR · Quotes only · {zoneLabel}. Browser alerts require the visible chain. {alerts.status==='error'?'Background rules unavailable.':!alerts.rules?'Checking background rules…':''}</small>:privateView?<p>Quotes only while this window stays open. Stop sharing before leaving this view.</p>:<>
        <PositionMonitor items={items} now={now}/>
        <RiskOverview revision={revision}/>
        <p>IBKR Flex · {history.lastSync?journalStamp(history.lastSync):'Sync time unavailable'} · Positions may have changed. Midpoint estimates exclude fees and assume 100 shares per contract.</p>
        {error&&<p role="alert">{error}</p>}
      </>}
      {items.map((p,index)=>{
        const row=index?pins.pins?.find(r=>r.key===p.key&&r.symbol===p.symbol&&(r.listing||r.symbol)===p.marketKey&&
          r.strike===p.strike&&r.expiry===p.expiry&&r.right===p.right):leg;
        const state=quoteState(row,chainClock(now,p.symbol),now);
        const mid=state==='Live'?spread(row).mid:null;
        const expiry=tradingDay(p.expiry);
        const cutoff=Date.parse(['SPY','QQQ'].includes(p.symbol)?expiry.optionsClose:expiry.close);
        const position=history.positions?.find(r=>r.key===p.key);
        const plans=history.plans?.filter(r=>r.key===p.key)||[];
        const rulesForContract=list=>(list||[]).filter(r=>r.key===p.key&&r.expiry===p.expiry&&r.symbol===p.symbol&&
          (!r.listing||r.listing===(p.marketKey||p.listing||p.symbol)));
        return <article key={p.key}>
          <div className="trade-metrics"><strong>{contractLabel(p)}</strong><span>{p.expiry}</span><b>{state} · Mid {usd(mid)}</b>
            <small>To scheduled expiry close · {elapsed(cutoff-now)}</small></div>
          {compact&&<>
            {mid!=null?<div className="monitor-spread">
              <span>Bid <b>{usd(row.bid)}</b></span><span>Ask <b>{usd(row.ask)}</b></span>
              <span>Width <b>{spread(row).percent.toFixed(2)}%</b></span>
              <small>{clockTime(Math.min(row.bidAt,row.askAt),true)} {zoneLabel}</small>
            </div>:<small>{row?.reason||'Waiting for a live bid and ask.'}</small>}
            {!privateView&&[...rulesForContract(alerts.rules),...rulesForContract(browser)].map(r=>
              <div key={r.id} className="monitor-rule">
                <span>{r.field} {r.above?'≥':'≤'} {r.target}{r.field==='spread'?'%':' USD'}</span>
                <strong className={r.hit?'amber':''}>{r.hit?'Triggered · '+clockTime(r.hit.at,true):r.paused?'Paused':r.state||'Browser · chain only'}</strong>
              </div>)}
          </>}
          {!index&&<>
            <p>Watching {elapsed(now-item.at)} {warnings.length>0&&<b className="amber" role="status"> · {warnings.join(' · ')}</b>}</p>
            {!privateView&&rules&&<details><summary>Monitoring thresholds</summary>
              <div className="trade-metrics">{Object.entries(fields).map(([k,label])=><label key={k}>{label}
                <input type="number" min="0" step="any" value={rules[k]??''} onChange={e=>change({...rules,[k]:e.target.value})}/></label>)}
                <label><input type="checkbox" disabled={!stage&&!rules.setup} checked={!!rules.setup} onChange={e=>change({...rules,setup:e.target.checked?stage:null})}/> Setup changes {rules.setup&&'from '+rules.setup}</label></div>
              <small>On-screen reminders for this active contract while the desk is open. Zero disables a limit. Price and size checks require fresh data.</small>
            </details>}
          </>}
          {!compact&&!privateView&&<>
            {!position?.fills?.length&&<small>{position?.fills?'No matching Flex fills':history.status==='loading'?'Checking fills…':'Fills unavailable'}</small>}
            {summarizeLots(position?.fills||[],mid).map(g=><section key={g.key}>
              <strong>{g.account} · {g.side}</strong>
              <p>Closed {g.exited} · Gross {usd(g.gross)} · Fees {usd(g.commissions)} · Net {usd(g.realized)}</p>
              {!!g.remaining&&<><p>Remaining {g.remaining} × {usd(g.average)} average · Mark value {usd(mid==null?null:mid*g.remaining*100)} · Oldest open lot {elapsed(now-Math.min(...g.open.map(f=>Date.parse(f.entryAt))))}</p>
                <div className="trade-metrics">Estimated open P/L {[-10,0,10].map(move=><span key={move}>{move===0?'At mid':move+'% mid'} <b>{usd(g.unrealized==null?null:g.unrealized+(g.side==='short'?-1:1)*mid*g.remaining*move)}</b></span>)}</div></>}
              <details><summary>Review fills and link plans</summary>
                {[...g.open,...g.closed].map(f=>{
                  const plan=plans.find(p=>p.id===f.planId);
                  return <div className="trade-metrics" key={f.id}>
                    <span>{journalStamp(f.entryAt)} · {f.quantity} × {usd(f.entryPrice)} · {f.exitAt?'Exit '+usd(f.exitPrice):'Open at sync'}</span>
                    <select aria-label={'Link plan for '+journalStamp(f.entryAt)} disabled={busy||!f.candidates.length} value={f.planId||''} onChange={e=>associate(p.key,f.id,e.target.value)}>
                      <option value="">{f.candidates.length?'Choose pre-entry plan':'No eligible plan'}</option>
                      {plans.filter(r=>f.candidates.includes(r.id)).map(r=><option key={r.id} value={r.id}>{journalStamp(r.created)} · {r.quantity} × {usd(r.entry)}</option>)}
                    </select>
                    {plan&&<span>Fill − plan per share {usd(f.entryPrice-plan.entry)}</span>}
                  </div>;
                })}
              </details>
            </section>)}
            {plans.length>0&&<details><summary>Saved plans · {plans.length}</summary>
              {plans.map(plan=><p key={plan.id}>{journalStamp(plan.created)} · {plan.side} · {plan.quantity} × {usd(plan.entry)} · Stop risk {usd(plan.risk)} · Target {usd(plan.target)}</p>)}
            </details>}
          </>}
        </article>;
      })}
    </div>
  </Modal>;
}
