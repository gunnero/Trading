import {chainSorts,strikeOrder} from './data/expiry-workspace.mjs';
import {ChainStudy,ExportLegs} from './ChainStudy';
import {contractQuery,fresh as recentReading} from './data/chain-study.mjs';
import {MetricHelp} from './MetricHelp';
import {useRecent} from './RecentDestinations';
import {visiblePoll} from './visiblePoll';
import {ChainAlignment} from './CrossMarket';
import './trading-focus.css';
import {LiquidityMap} from './LiquidityMap';
import {ContractHealth} from './ContractHealth';
import {FloatingDesk} from './FloatingDesk';
import {contractSnapshot} from './data/desk-contract.mjs';
import {apiFetch} from './auth-client';
import {premiumMoves} from './data/premium-moves.mjs';
import {TradingPanels,useTradingLayout} from './TradingLayout';
import {FeedHealth} from './FeedHealth';
import {SessionStats,useIntraday} from './SessionStats';
import {useZoneRoles} from './ZoneRoles';
import {LevelDistance} from './LevelDistance';
import {LiveChecklist} from "./LiveChecklist";
import {CreateContractPlan} from './ContractPlans';
import {SpreadHistory} from './SpreadHistory';
import {ChainChart} from './ChainChart';
import {ChainCountdown} from './ChainCountdown';
import {ContractAlerts} from './ContractAlerts';
import {PositionSize} from './PositionSize';
import {ContractFilters} from './ContractFilters';
import {filterContracts,validFilters} from './data/contract-filters.mjs';
import {ProfitCalculator} from './ProfitCalculator';
import {QuoteTick} from './QuoteTick';
import {ContractComparison} from './ContractComparison';
import {ChainKeys} from './ChainKeys';
import {FeedWarning,WarningSound} from './FeedWarning';
import {usePins,PinBar,PinButton} from './OptionPins';
import {useBriefSource} from './ReturnBrief';
import {AwayActivity} from './AwayActivity';
import {memo,lazy,Suspense,useId,useEffect,useImperativeHandle,useMemo,useRef,useState} from 'react';
import {ArrowClockwise,CaretLeft,CaretRight,Crosshair,BookmarkSimple,ChartLine} from '@phosphor-icons/react';
import {PageHeader} from './PageHeader';
import {useDisplayTime} from './DisplayTime';
import {optionKey,readView,writeView} from './useDeskView';
import {optionListings,contractView,restoreChain} from './data/option-listings.mjs';
import {CompactFlow} from './FlowView';
import {OptionFlow} from './OptionFlow';
import {ZeroDay} from './ZeroDay';
import {useStockSetupDetails} from './useStockSetup';
import {SetupExplanation} from './SetupExplanation';
import {Modal} from './DeskModal';
import {useOptions,optionRequest} from './useOptionChain';
import {addDays} from './data/calendar.mjs';
import {chainClock,contractLabel,daysToExpiry,closest,quoteState,liquidityFlags,spread,positive,fillable,moneyness} from './data/option-chain.mjs';
import './options-chain.css';

const Premium=lazy(()=>import('./OptionPremium'));
const formats=Array.from({length:5},(_,d)=>new Intl.NumberFormat('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}));
const num=(n,d=2)=>Number.isFinite(n)?formats[d].format(n):'—';
const usd=n=>Number.isFinite(n)?(n<0?'−$':'$')+num(Math.abs(n)):'—';
const pct=n=>Number.isFinite(n)?num(n*100)+'%':'—';
const expiryFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const date=d=>expiryFormat.format(new Date(d+'T12:00Z'));
const dte=(today,d)=>daysToExpiry(today,d)+' DTE';
const columns={
  Quotes:['OI','Vol','IV','Δ','Last','Bid','Ask'],
  Greeks:['IV','Theta','Vega','Gamma','Delta','Bid','Ask'],
  Spread:['OI','Vol','Width','Width %','Mid','Bid','Ask'],
  Moves:['Bid','Ask','Mid','Width %','15m','5m','1m'],
};
const customKey='trading-desk.chain-columns.v1';
const available=[...new Set(Object.values(columns).flat().filter(k=>k!=='Δ'))];
const defaults=['OI','Vol','IV','Delta','Last','Bid','Ask'];
function readColumns(){
  const list=readView(customKey);
  return Array.isArray(list)&&list.length&&list.length<=7&&new Set(list).size===list.length&&
    list.every(k=>available.includes(k))?list:defaults;
}

function ColumnEditor({fields,apply}){
  const [draft,edit]=useState(null);
  function move(i,d){
    const next=draft.slice();
    next.splice(i+d,0,...next.splice(i,1));
    edit(next);
  }
  return <>
    <button className="oc-date" onClick={()=>edit(fields)}>Edit columns</button>
    {draft&&<Modal title="Custom chain columns" onClose={()=>edit(null)}>
      <div className="oc-calc">
        <p>Choose up to seven metrics, ordered from the outside toward the strike. Puts mirror calls. Narrow views keep the nearest five or three.</p>
        <div className="oc-columns">
          {draft.map((field,i)=><div key={field}>
            <strong>{field}</strong>
            <button className="oc-date" aria-label={'Move '+field+' outward'} disabled={!i} onClick={()=>move(i,-1)}>↑</button>
            <button className="oc-date" aria-label={'Move '+field+' inward'} disabled={i===draft.length-1} onClick={()=>move(i,1)}>↓</button>
            <button className="text-button" aria-label={'Remove '+field} onClick={()=>edit(draft.filter(k=>k!==field))}>Remove</button>
          </div>)}
        </div>
        <div className="oc-actions">{available.filter(k=>!draft.includes(k)).map(k=>
          <button className="oc-date" key={k} disabled={draft.length===7} onClick={()=>edit([...draft,k])}>+ {k}</button>)}</div>
        <div className="oc-line"><button className="text-button" onClick={()=>edit(defaults)}>Reset columns</button>
          <button className="button primary" disabled={!draft.length} onClick={()=>{apply(draft);edit(null);}}>Save columns</button></div>
      </div>
    </Modal>}
  </>;
}
function values(row,fields,moves){
  const g=row.model||{},s=spread(row);
  const data={Bid:num(row.bid),Ask:num(row.ask),Last:num(row.last),Mid:num(s?.mid,3),
    OI:num(row.oi,0),Vol:num(row.volume,0),IV:pct(g.iv),'Δ':num(g.delta,3),Delta:num(g.delta,3),
    Theta:num(g.theta,3),Vega:num(g.vega,3),Gamma:num(g.gamma,4),
    Width:num(s?.width),'Width %':s?num(s.percent,1)+'%':'—'};
  ['1m','5m','15m'].forEach((field,i)=>{
    const value=moves?.[i];
    data[field]=Number.isFinite(value)?(value>0?'+':'')+num(value,1)+'%':'—';
  });
  return fields.map(field=>data[field]);
}
const mobile={Moves:[4,5,6],Quotes:[4,5,6],Greeks:[2,3,4],Spread:[2,3,4]};
const Cells=memo(function Cells({right,items,mode,leg,now,fields=items}){
  function content(value,i){
    const field=fields[i];
    if(leg&&['1m','5m','15m'].includes(field)&&value!=='—')return <b className={value.startsWith('+')?'green':value.startsWith('-')?'red':''}>{value}</b>;
    if(!leg||!['Bid','Ask','Last','Mid'].includes(field))return value;
    const at=field==='Mid'?Math.max(leg.askAt,leg.bidAt):field==='Last'?leg.tradeTime:leg[field.toLowerCase()+'At'];
    const price=field==='Mid'?spread(leg)?.mid:leg[field.toLowerCase()];
    return <QuoteTick key={leg.key+field} value={now-at<=15000&&at<=now+1000?price:null} at={at}>{value}</QuoteTick>;
  }
  const cells=items.map((v,i)=>{
    const pos=i+7-items.length,small=mode==='Custom'?pos>=4:mobile[mode].includes(i);
    return <span key={fields[i]} className={'oc-col-'+pos+(small?' oc-small':'')+
      (['Bid','Ask'].includes(fields[i])?' oc-price':'')}>{content(v,i)}</span>;
  });
  return right==='C'?cells:cells.reverse();
},(a,b)=>{
  if(a.mode!==b.mode||a.right!==b.right||a.fields!==b.fields||a.items.length!==b.items.length||
     a.items.some((value,i)=>value!==b.items[i])||a.leg?.key!==b.leg?.key)return false;
  if(!a.leg)return true;
  return ['askAt','bidAt','tradeTime'].every(k=>a.leg[k]===b.leg[k]&&recentReading(a.leg[k],a.now)===recentReading(b.leg[k],b.now));
});
// Bid/ask are local receipts. Only IBKR's trade timestamp dates the last trade.
function quoteTimes(leg,display,now,compact=false){
  function stamp(price,at){
    if(!positive(price)||!positive(at)||at>now+1000)return '—';
    return compact&&display.displayDay(at)===display.displayDay(now)
      ?display.clockTime(at,true):display.journalStamp(at);
  }
  return {bid:stamp(leg.bid,leg.bidAt),ask:stamp(leg.ask,leg.askAt),trade:stamp(leg.last,leg.tradeTime)};
}
function Matrix({order,sort,moves,data,mode,selected,pick,clock,now,matches,custom}){
  const matrixId=useId();
  const display=useDisplayTime();
  const chosen=(matches||data.contracts).find(c=>c.key===selected);
  const times=chosen&&quoteTimes(chosen,display,now,true);
  const fields=mode==='Custom'?custom:columns[mode];
  const spot=data.stock?.last,atm=closest(data.strikes,spot);
  return <div className="oc-table" data-sort={sort} data-view={mode} style={{'--count':fields.length}} aria-label="Options by strike" role="group">
    <div className="oc-row oc-group"><span>Calls</span><span>Strike</span><span>Puts</span></div>
    <div className="oc-row oc-head">
      <div><Cells right="C" items={fields} mode={mode}/></div><b>USD</b>
      <div><Cells right="P" items={fields} mode={mode}/></div>
    </div>
    {order.filter(strike=>!matches||matches.some(c=>c.strike===strike)).map(strike=>{
      function side(right){
        const row=data.contracts.find(c=>c.strike===strike&&c.right===right);
        if(!row)return <div className="oc-missing">{data.status==='loading'?'…':'Unavailable'}</div>;
        if(matches&&!matches.includes(row))return <div className="oc-missing">—</div>;
        const money=moneyness(row,spot);
        const status=quoteState(row,clock,now);
        const flags=liquidityFlags(row,clock,now)?.flags.join(', ');
        const state=status+(row.issue?' '+row.issue:'')+' · '+money+(flags?' · '+flags:'');
        const description=contractLabel(row)+' · '+state;
        const items=values(row,fields,status==='Live'?moves.get(row.key):null);
        // Keep the control's name stable as quotes tick. Read the fields in their
        // displayed order, including values hidden on the smaller screens.
        const id=matrixId+'-'+right+'-'+strike;
        const readings=fields.map((name,i)=>name+' '+items[i]);
        return <div className="oc-side">
          <button type="button" title={description} data-strike={strike} data-side={right} data-liquidity={flags||undefined}
            aria-label={contractLabel(row)} aria-describedby={selected===row.key?id+' '+matrixId+'-times':id} aria-pressed={selected===row.key}
            className={(money==='In the money'?'oc-itm ':'')+(['Stale','Restricted','Delayed','Incomplete'].includes(status)?'oc-muted':'')}
            onClick={()=>pick(row)}/>
          <div aria-hidden="true" className="oc-values">
            <Cells right={right} items={items} mode={mode} fields={fields} leg={status==='Live'?row:null} now={now}/>
          </div>
          <span id={id} hidden>{state} · {(right==='C'?readings:readings.reverse()).join(', ')}</span>
        </div>;
      }
      return <div key={strike} className={'oc-row oc-pair'+(atm===strike?' oc-atm':'')}>
        {side('C')}<strong>{strike}{atm===strike&&<small>ATM</small>}</strong>{side('P')}
        {chosen?.strike===strike&&<small className="oc-quote-times" id={matrixId+'-times'}>
          <span>{chosen.right==='C'?'Call':'Put'} · {quoteState(chosen,clock,now)} · {display.zoneLabel}</span>
          <span>Bid received <b>{times.bid}</b></span>
          <span>Ask received <b>{times.ask}</b></span>
          <span>Last trade <b>{times.trade}</b></span>
        </small>}
      </div>;
    })}
  </div>;
}

function Ticket({leg,position,save,busy,cancel,error}){
  const [fee,setFee]=useState('0'),[quantity,setQuantity]=useState(String(position?.entry.quantity||1));
  const price=position?leg.bid:leg.ask,total=(price*100+(position?-1:1)*Number(fee))*Number(quantity);
  return <Modal title={position?'Close paper position':'Simulate a long option'} subtitle={contractLabel(leg)+' · '+date(leg.expiry)} onClose={cancel}>
    <form className="oc-ticket" onSubmit={async event=>{
      event.preventDefault();
      if(await save({action:position?'sell':'buy',position:position?.id,key:leg.key,price,fee:Number(fee),quantity:Number(quantity),confirm:true}))cancel();
    }}>
      <p>Simulation only. Uses the displayed {position?'bid':'ask'} of {usd(price)} × 100 shares. The fill is rejected if the price changes, size is insufficient or the quote goes stale.</p>
      <label>Contracts<input required type="number" min="1" max="100" step="1" readOnly={!!position} value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
      <label>Fee per contract for this fill ($)<input required type="number" min="0" max="100" step=".01" value={fee} onChange={e=>setFee(e.target.value)}/></label>
      <strong>{position?'Simulated credit':'Simulated debit'} · {usd(total)}</strong>
      {error&&<p role="alert">{error}</p>}
      <div className="oc-line"><button type="button" disabled={busy} onClick={cancel} className="button secondary">Cancel</button>
        <button className="button primary" disabled={busy}>Confirm paper {position?'exit':'entry'}</button></div>
    </form>
  </Modal>;
}

function ContractMonitor({leg,clock,now,onOpen}){
  const [compact,toggle]=useState(false);
  const status=quoteState(leg,clock,now);
  const live=status==='Live';
  const fresh=(at,age)=>live&&Number.isFinite(at)&&at>=now-age&&at<=now+1000;
  return <aside className="oc-monitor" aria-label="Selected contract monitor">
    <button className="oc-monitor-title" aria-label="Jump to contract details" onClick={onOpen}>
      <strong>{contractLabel(leg)}</strong> <small>{leg.expiry}</small>
      <b className={live?'green':'amber'}>{status}</b>
    </button>
    {!compact&&<div className="oc-readings" key={leg.key}>
      {['bid','ask'].map(field=><div key={field}><small>{field==='bid'?'Bid':'Ask'}</small>
        {live?<QuoteTick value={leg[field]} at={leg[field+'At']}>{num(leg[field])}</QuoteTick>:'—'}</div>)}
      <div><small>Spread</small>{live?num(spread(leg).percent,2)+'%':'—'}</div>
      <div><small>Delta</small>{fresh(leg.model?.at,15000)?num(leg.model.delta,3):'—'}</div>
      <div><small>Volume</small>{fresh(leg.volumeAt,300000)?num(leg.volume,0):'—'}</div>
    </div>}
    <button className="oc-date" aria-expanded={!compact} aria-label="Toggle monitor readings"
      onClick={()=>toggle(!compact)}>{compact?'+':'−'}</button>
  </aside>;
}

function Selection({desk,askContract,onHistory,leg,stock,pinning,frame,setFrame,spot,clock,now,setup,save,book,busy,review}){
  const display=useDisplayTime();
  const {clockStamp,journalStamp,zoneLabel}=display;
  const times=quoteTimes(leg,display,now);
  const [section,choose]=useState('All');
  const saved=book.picks.some(p=>p.key===leg.key);
  const g=leg.model||{},s=spread(leg),state=quoteState(leg,clock,now);
  const liquidity=liquidityFlags(leg,clock,now);
  const positions=book.positions.filter(p=>p.key===leg.key&&!p.exit);
  const alignment=setup.stage==='confirmed'?(setup.direction==='bullish')===(leg.right==='C')?'Matches':'Opposes':null;
  const fields=[['Bid × size',num(leg.bid)+' × '+num(leg.bidSize,0)],['Ask × size',num(leg.ask)+' × '+num(leg.askSize,0)],
    ['Mid',num(s?.mid,3)],['Spread',s?num(s.width)+' · '+num(s.percent,1)+'%':'—'],
    ['Volume',num(leg.volume,0)],['Open interest',num(leg.oi,0)],['Delta',num(g.delta,4)],['Gamma',num(g.gamma,4)],
    ['Theta',num(g.theta,4)],['Vega',num(g.vega,4)],['Model IV',pct(g.iv)],['Model underlying',usd(g.underlying)]];
  return <section className="oc-box oc-detail">
    <div className="oc-line oc-detail-title">
      <div><h2>{contractLabel(leg)} <span>· {date(leg.expiry)}</span></h2>
        <small>{moneyness(leg,spot)} · {state}{leg.issue?' · IBKR '+leg.issue:''} · Last trade {usd(leg.last)} · {times.trade} {zoneLabel}</small></div>
      <div className="oc-actions" hidden={!['All','Actions'].includes(section)}>
        <ExportLegs legs={[leg]} now={now}/>
        <button className="button secondary" onClick={()=>askContract(contractSnapshot(leg,frame,now))}>Ask about this contract</button>
        <ProfitCalculator key={leg.key} leg={leg} stock={stock} clock={clock} now={now}/>
        <PositionSize key={"size"+leg.key} leg={leg} clock={clock} now={now}/>
        <button className="button secondary" aria-pressed={desk.tracked?.key===leg.key} onClick={()=>desk.track(contractSnapshot(leg,frame,now))}>Active trade mode</button>
        <CreateContractPlan key={"plan"+leg.key} leg={leg} clock={clock} now={now}/>
        <PinButton {...pinning} leg={leg}/>
        <button className="button secondary" disabled={busy||!Number.isInteger(book.revision)} onClick={()=>save({action:saved?'remove':'save',key:leg.key})}>
          <BookmarkSimple size={17} weight={saved?'fill':'regular'}/>{saved?'Remove pick':'Save pick'}</button>
        <button className="button primary" disabled={busy||!Number.isInteger(book.revision)||!fillable(leg,'ask',1,clock,now)} onClick={()=>review({leg})}>Paper buy</button>
      </div>
    </div>
    <div className="oc-switch contract-sections" role="group" aria-label="Contract sections">
      {['All','Pricing','Greeks','Liquidity','Chart','Analysis','Actions'].map(label=><button type="button" aria-label={"Contract "+label} aria-pressed={section===label} key={label} onClick={()=>choose(label)}>{label}</button>)}
    </div>
    <div className="oc-liquidity" hidden={!['All','Liquidity'].includes(section)}>
      <strong>Liquidity</strong>
      {!liquidity?<span>Waiting for live bid and ask</span>:<>
        {liquidity.flags.map(flag=><b key={flag}>{flag}</b>)}
        {!liquidity.complete?<span>Partial readings</span>:!liquidity.flags.length&&<span>No thresholds triggered</span>}
      </>}
    </div>
    <div className={'oc-split'+(section==='All'?'':' single-pane')}>
      {['All','Chart'].includes(section)&&<Suspense fallback={<p>Loading chart…</p>}><Premium onHistory={onHistory} leg={leg} frame={frame} setFrame={setFrame}/></Suspense>}
      <div className="oc-stats" hidden={section==='Chart'}>
        {['All','Liquidity'].includes(section)&&<SpreadHistory key={leg.key} leg={leg} clock={clock} now={now}/>}
        <dl>{fields.map(([name,value],i)=><div hidden={section!=='All'&&section!==(i<4?'Pricing':i<6?'Liquidity':'Greeks')} key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        <small hidden={!['Analysis','All'].includes(section)}>{alignment?alignment+' the confirmed '+setup.direction+' setup for '+setup.sessionDate+'.':'No confirmed underlying setup.'} The setup uses underlying candles. Model inputs can differ from the last underlying trade.</small>
        <small>IBKR · {zoneLabel} · Bid received {times.bid} · Ask received {times.ask} · Model {g.at?clockStamp(g.at):'—'} · OI {leg.oiAt?clockStamp(leg.oiAt):'—'}</small>
        {!fillable(leg,'ask',1,clock,now)&&<small>Paper fills require live bid, ask and sufficient size received within 15 seconds during option hours.</small>}
        {positions.map(p=><button key={p.id} className="button secondary" disabled={busy||!Number.isInteger(book.revision)||!fillable(leg,'bid',p.entry.quantity,clock,now)} onClick={()=>review({leg,position:p})}>
          Close {p.entry.quantity} paper · entry {usd(p.entry.price)} at {journalStamp(p.entry.at)}</button>)}
      </div>
    </div>
  </section>;
}

function Book({book,load,save,busy,now,listings}){
  const expired=c=>c.expiry<chainClock(now,c.symbol).first;
  const removed=c=>!listings.has(c.listing||c.symbol);
  const {journalStamp,zoneLabel}=useDisplayTime();
  return <section className="oc-box oc-book">
    <div className="oc-line"><h2>Paper options</h2><a href="#journal/strategy">Underlying strategy history ↗</a></div>
    <small>Manual simulations only · Buy at ask and close at bid, 100 shares per contract. No broker orders, automatic exercise or settlement. Expired positions without exits stay unmeasured.</small>
    {book.message&&<p role="alert">{book.message}</p>}
    <h3>Saved picks · {book.picks.length}</h3>
    {!book.picks.length&&<small>Select a call or put to save it for later.</small>}
    {book.picks.map(c=><div key={c.key} className="oc-line oc-record">
      <button className="text-button" disabled={expired(c)||removed(c)} onClick={()=>load(c)}>{contractLabel(c)} · {date(c.expiry)} {expired(c)?'· Expired':removed(c)?'· Removed from watchlist':''}</button>
      <button className="text-button" disabled={busy} onClick={()=>save({action:'remove',key:c.key})}>Remove</button></div>)}
    <h3>Simulation history · {book.positions.length}</h3>
    {!book.positions.length&&<small>No option simulations recorded.</small>}
    {book.positions.map(p=><div key={p.id} className="oc-line oc-record">
      <div><button className="text-button" disabled={expired(p)||removed(p)} onClick={()=>load(p)}>{contractLabel(p)} · {date(p.expiry)}</button>
        <small>{p.entry.quantity} × {usd(p.entry.price)} · {journalStamp(p.entry.at)}{p.exit?' → '+usd(p.exit.price)+' · '+journalStamp(p.exit.at):''} {zoneLabel} · Fees {usd((p.entry.fee+(p.exit?.fee||0))*p.entry.quantity)}</small></div>
      <strong>{p.exit?'Net '+usd(p.net):expired(p)?'Expired · no exit':removed(p)?'Removed from watchlist':'Open · select to close'}</strong>
    </div>)}
  </section>;
}

const primaryKeys=['SPY','QQQ'];
function tickerState(id){
  if(!primaryKeys.includes(id))return;
  const saved=readView(optionKey+'.'+id);
  return saved?.marketKey===id?saved:null;
}

const summaryKey='desk.flow.compact.v1';
export default function OptionsChain({flowView,switchView,notifyFlow,focused,desk,askContract,setupAlerts,actions,pending,calendar,onCalendar,primary,alertButton,recapButton,focusButton,explicit,sheet,interval,watchlist}){
  const listings=useMemo(()=>optionListings(watchlist),[watchlist]);
  const [requested]=useState(()=>pending.current?.marketKey===explicit?pending.current:null);
  useEffect(()=>{pending.current=null;},[pending]);
  const [initial]=useState(()=>{
    const last=readView(optionKey);
    const saved=tickerState(explicit||last?.marketKey)||last;
    return requested?{...(saved?.marketKey===explicit?saved:{}),...requested}:saved;
  });
  const [restored]=useState(()=>restoreChain(initial,listings,explicit,Date.now()));
  const restoring=useRef(restored?.view);
  const [premium,setPremium]=useState(null);
  const [premiumFrame,setPremiumFrame]=useState(restored?.frame||'2m');
  const [view,setView]=useState(()=>restored?.view||(listings.has(primary)?contractView(primary,listings.get(primary)):null));
  const marketKey=view?.listing||view?.symbol,entry=listings.get(marketKey);
  const [summary,setSummary]=useState(()=>readView(summaryKey)===true);
  const preference={enabled:summary,change:value=>{
    setSummary(value);
    writeView(summaryKey,value);
    if(readView(summaryKey)!==value)setNotice('Summary preference applies to this view only. Browser storage unavailable.');
  }};
  const [flowRefresh,reloadFlow]=useState(0);
  const [alertRevision,reloadAlerts]=useState(0);
  const remote=useOptions(entry?'alerts':null,alertRevision,5000);
  const flow=useOptions('flow',flowRefresh,60000);
  const [mode,setMode]=useState(restored?.mode||'Quotes'),[selected,select]=useState(restored?.selected||''),[refresh,reload]=useState(0);
  const [query,typeQuery]=useState(''),target=useRef(null);
  const [monitor,monitorOnly]=useState(false);
  const [ticket,review]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
  const [bookRefresh,sync]=useState(0);
  const [time,tick]=useState(Date.now);
  const top=useRef(null),detail=useRef(null),scrollToLeg=useRef(!!requested);
  const symbol=entry?.symbol,{zoneLabel,journalStamp,clockTime,displayDay}=useDisplayTime();
  const data=useOptions(entry?'chain?'+new URLSearchParams(view)+(flowView?'&aggregate=1':''):null,refresh,2000,true);
  const ledger=useOptions('paper',bookRefresh,30000);
  const book={picks:[],positions:[],...ledger};
  const {setup,instrument,sourceDate,frame,data:setupData}=useStockSetupDetails(entry||listings.get('SPY'),sheet,interval,!!entry);
  const intraday=useIntraday(entry&&marketKey);
  const roles=useZoneRoles(instrument,sourceDate,marketKey,!!entry);
  const now=Math.max(time,Date.now(),data.serverTime||0),clock=data.clock||chainClock(now,symbol);
  const dates=data.dates||[],expiry=data.expiry||view?.expiry||'';
  const spot=data.stock?.last,rows=data.contracts||[],strikes=data.strikes||[],window=data.window||[];
  const {layout,editor}=useTradingLayout();
  const displayLayout=focused||monitor?{...layout,setup:false,context:false,order:['chain','details'],position:'left'}:layout;
  const splitKey='trading-desk.split.v1';
  const [split,setSplit]=useState(()=>restored&&typeof initial.split==='boolean'?initial.split:readView(splitKey)===true);
  const [custom,setCustom]=useState(readColumns);
  const [sorts,setSorts]=useState(()=>Object.fromEntries(primaryKeys.map(id=>[id,tickerState(id)?.sort])));
  const sort=typeof sorts[marketKey]==='string'&&Object.hasOwn(chainSorts,sorts[marketKey])?sorts[marketKey]:'ascending';
  const changeSort=value=>setSorts(old=>({...old,[marketKey]:value}));
  const [filters,setFilters]=useState(()=>Object.fromEntries(primaryKeys.map(id=>[id,validFilters(tickerState(id)?.filters)||{}])));
  const criteria=filters[marketKey]||{};
  const parsed=validFilters(criteria);
  const matches=Object.keys(criteria).length?(parsed?filterContracts(rows,parsed,clock,now):[]):null;
  // Retain only the layout (not live eligibility) through a return check.
  // Otherwise cached rows drop out of filters and revert to strike order.
  const lastLayout=useRef(null);
  const held=data.checking&&lastLayout.current?.filters===filters?lastLayout.current:null;
  const matrixRows=held?.keys?rows.filter(row=>held.keys.includes(row.key)):matches;
  const order=held?.sort===sort?held.order:strikeOrder(window,sort,matches||rows,clock,now);
  useEffect(()=>{
    if(!data.checking)lastLayout.current={filters,sort,order,keys:matches?.map(row=>row.key)};
  },[data.checking,filters,sort,order,matches]);
  const midpoints=useRef(new Map());
  const [moves,updateMoves]=useState(()=>new Map());
  useEffect(()=>{
    if(data.status==='ready'&&!document.hidden)updateMoves(premiumMoves(midpoints.current,data.contracts||[],clock,now));
    else updateMoves(new Map());
  },[data.contracts,data.status]);
  const pinning=usePins(listings,now,rows,data.checking);
  const active=rows.find(c=>c.key===selected);
  const recent=useRecent();
  useEffect(()=>{
    if(active&&data.status==='ready'){
      const {symbol,expiry,strike,right,key}=active;
      recent.visit('Contract-'+key,{marketKey,symbol,expiry,strike,right,key});
    }
  },[active?.key,data.status,marketKey,recent]);
  useBriefSource(desk.tracked?null:desk.briefSource,active,premiumFrame,entry);
  const pendingSelection=useRef(requested?.selected);
  function inspect(key){
    if(!key)return;
    void apiFetch('/api/desk/decisions',{method:'POST',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify({key})})
      .then(r=>{if(!r.ok)throw Error();}).catch(()=>setNotice('Selection unavailable in the decision timeline.'));
  }
  useEffect(()=>{
    if(active&&active.key===pendingSelection.current&&data.status==='ready'){
      pendingSelection.current=null;inspect(active.key);
    }
  },[active?.key,data.status]);
  useEffect(()=>{
    if(!pendingSelection.current||data.status!=='ready'||active||selected!==pendingSelection.current)return;
    setNotice('This exact contract could not be verified. No substitute was selected.');
    pendingSelection.current=null;
    select('');
  },[data.status,active,selected]);
  const center=window[Math.floor(window.length/2)]||view?.center||0;
  useEffect(()=>{
    if(data.status==='ready'&&entry&&expiry){
      const snapshot={marketKey,expiry,center,mode,sort,frame:premiumFrame,selected,split};
      writeView(optionKey,snapshot);
      if(active)writeView(optionKey+'.selection.'+marketKey+'.'+expiry,{...snapshot,center:active.strike});
      if(primaryKeys.includes(marketKey)&&parsed)writeView(optionKey+'.'+marketKey,{...snapshot,filters:parsed});
    }
  },[data.status,!!entry,marketKey,expiry,center,mode,premiumFrame,selected,filters,split,sort]);
  useEffect(()=>{
    if(entry&&view===restoring.current&&view?.expiry&&data.status==='unavailable'&&dates.length&&!dates.includes(view.expiry)){
      setView(contractView(marketKey,entry));
      select('');
      setNotice('Saved expiration is no longer listed. Showing the nearest available date.');
    }
  },[data.status,view,restored,dates,marketKey,entry]);
  const left=strikes.indexOf(window[0]),right=strikes.indexOf(window.at(-1));
  const readings=rows.map(row=>quoteState(row,clock,now));
  const states=new Set(readings);
  const lastQuote=Math.max(0,...rows.flatMap(row=>[row.askAt||0,row.bidAt||0]));
  const status=['offline','disabled'].includes(data.status)?'Disconnected':data.checking?'Verifying · Cached':data.cached?'Reconnecting · Cached':data.status==='loading'?'Connecting':!rows.length?'Unavailable':states.size===1?[...states][0]:'Mixed coverage';
  const live=readings.filter(state=>state==='Live').length;
  useEffect(()=>visiblePoll(()=>tick(Date.now()),1000),[]);
  useEffect(()=>{
    if(active&&scrollToLeg.current){detail.current?.scrollIntoView({block:'nearest'});scrollToLeg.current=false;}
  },[active?.key,selected]);
  function change(id,expiry='',center=0,key=''){
    if(!listings.has(id))return;
    if(explicit&&id!==explicit)history.replaceState(history.state,'','#options');
    if(id===marketKey&&!expiry&&!center&&!key)return;
    target.current=null;
    if(expiry&&!center&&!key){
      const stored=readView(optionKey+'.selection.'+id+'.'+expiry);
      const candidate=restoreChain(stored,listings,id,Date.now());
      if(candidate?.view.expiry===expiry&&candidate.selected){center=candidate.view.center;key=candidate.selected;}
    }
    const saved=tickerState(id);
    const previous=restoreChain(saved,listings,id,Date.now());
    if(id!==marketKey){
      setPremiumFrame(previous?.frame||'2m');
      setMode(previous?.mode||'Quotes');
      if(typeof saved?.split==='boolean')setSplit(saved.split);
    }
    // A pin, explicit expiry or strike request takes precedence over remembered navigation.
    const resume=previous&&!expiry&&!center&&!key;
    restoring.current=resume?previous.view:null;
    setView(resume?previous.view:contractView(id,listings.get(id),expiry,center));
    pendingSelection.current=key||null;
    select(resume?previous.selected:key);scrollToLeg.current=!!key;
    setError('');setNotice('');reload(n=>n+1);
  }
  function findContract(event){
    event.preventDefault();
    const intent=contractQuery(query,listings,clock.today);
    if(!intent||intent.expiry<chainClock(now,listings.get(intent.listing)?.symbol).first){
      setNotice('Enter a unique listed symbol, unexpired date, strike and side, such as QQQ 2027-01-15 670 C.');return;
    }
    change(intent.listing,intent.expiry,intent.strike);
    target.current=intent;
  }
  useEffect(()=>{
    const request=target.current;
    if(!request||marketKey!==request.listing||data.status!=='ready'||data.cached)return;
    const exact=rows.find(row=>row.expiry===request.expiry&&row.strike===request.strike&&row.right===request.right&&
      (row.listing||row.symbol)===request.listing);
    target.current=null;
    if(!exact){setNotice('Exact contract unavailable in the verified chain.');return;}
    select(exact.key);scrollToLeg.current=true;inspect(exact.key);
  },[marketKey,data.status,data.cached,data.contracts]);
  function restorePreset(p){
    if(!dates.includes(p.expiry)||!strikes.includes(p.center)&&expiry===p.expiry||!validFilters(p.filters)||
       p.sort!=null&&(typeof p.sort!=='string'||!Object.hasOwn(chainSorts,p.sort))||
       ![...Object.keys(columns),'Custom'].includes(p.mode)||!Array.isArray(p.custom)||!p.custom.length||p.custom.length>7||
       !p.custom.every(k=>available.includes(k))||!Number.isFinite(p.center)||p.center<=0||p.center>=100000){
      setNotice('Preset unavailable. Check listed dates, strike and columns.');return;
    }
    changeSort(p.sort??'ascending');
    setMode(p.mode);setSplit(!!p.split);setCustom(p.custom);
    setFilters(old=>({...old,[marketKey]:p.filters}));
    change(marketKey,p.expiry,p.center);
  }
  useImperativeHandle(actions,()=>({contracts:rows,open(target){
    if(rows.some(c=>c.key===target.selected)){
      inspect(target.selected);select(target.selected);
      detail.current?.scrollIntoView({block:'center'});
    }else change(target.marketKey,target.expiry,target.center,target.selected);
  }}));
  async function save(input){
    if(busy)return false;
    setBusy(true);setError('');setNotice('');
    try{
      await optionRequest('paper',new AbortController().signal,{...input,revision:ticket?.revision??book.revision});
      setNotice(({save:'Pick saved.',remove:'Pick removed.',buy:'Paper entry recorded.',sell:'Paper exit recorded.'})[input.action]);
      sync(n=>n+1);return true;
    }catch(e){setError(e.message);sync(n=>n+1);return false;}
    finally{setBusy(false);}
  }
  return <div ref={top}>
    <PageHeader title={flowView?'Options Flow':'Options Chain'} helpTopic="Options Chain" titleAccessory={focusButton} description="Watchlist · SMART · USD per share" actions={
      <div className="oc-actions"><FloatingDesk focused={focused} desk={{...desk,pins:pinning.pins.map(p=>rows.find(x=>x.key===p.key)||pinning.extra.find(x=>x.key===p.key)||p)}} marketKey={marketKey} leg={active} frame={premiumFrame} now={now}/><ChainKeys root={top} chain={data} marketKey={marketKey} change={change}/><WarningSound/>
        {!focused&&editor(split,(value,saved)=>{
          writeView(splitKey,value);setSplit(value);
          if(!saved)setNotice('Browser storage unavailable. Layout applies to this view only.');
        })}
        <FeedHealth chain={data} symbol={symbol} now={now} clock={clock} status={status} remote={remote} setupAlerts={setupAlerts} intraday={intraday} active={active}/>
        {!focused&&alertButton}{!focused&&recapButton}<button className="button secondary" onClick={()=>reload(n=>n+1)}><ArrowClockwise size={16}/>Refresh</button></div>}/>
    <div className={'oc'+(monitor?' oc-monitor-mode':'')}>
      <div className="oc-line">
        <div className="oc-switch" role="group" aria-label="Options Chain view">
          <button aria-pressed={!flowView} onClick={()=>!flowView||switchView(false)}>Classic</button>
          <button aria-pressed={flowView} onClick={()=>flowView||switchView(true)}>Flow</button>
        </div>
        {(flowView||summary)&&entry&&!focused&&!monitor&&<button className="text-button" onClick={()=>{
          const card=top.current.querySelector('.fv-summary');
          card?.focus({preventScroll:true});
          card?.scrollIntoView({block:'start'});
        }}>Jump to Flow summary ↓</button>}
      </div>
      <form className="chain-find" onSubmit={findContract}>
        <input aria-label="Find contract" placeholder="QQQ 2027-01-15 670 C" maxLength={70} value={query} onChange={e=>typeQuery(e.target.value)}/>
        <button type="submit" className="oc-date">Find contract</button>
        <button type="button" className="oc-date" aria-pressed={monitor} onClick={()=>monitorOnly(!monitor)}>{monitor?'Exit compact chain':'Compact chain'}</button>
      </form>
      <ChainCountdown focused={focused} calendar={calendar} now={time} onOpen={onCalendar}/>
      <FeedWarning key={JSON.stringify(view)} source="options" checking={data.checking} live={clock.open&&live>0}
        loss={chainClock(now,symbol).open&&data.status!=='other'&&(data.status!=='loading'||data.cached)&&status}/>
      <PinBar {...pinning} rows={rows} clock={clock} now={now} open={p=>{
        if(rows.some(row=>row.key===p.key)){inspect(p.key);select(p.key);detail.current.scrollIntoView({block:'center'});}
        else change(p.marketKey,p.expiry,p.strike,p.key);
      }}/>
      {active&&<ContractMonitor leg={active} clock={clock} now={now}
        onOpen={()=>detail.current?.scrollIntoView({block:'start'})}/>}
      {active&&<ContractHealth key={active.key} leg={active} stock={data.stock} clock={clock} now={now}/>}
      <AwayActivity key={JSON.stringify(view)} chain={data} status={status}/>
      <section className="oc-box">
        <div className="oc-line oc-toolbar">
          <div className="oc-actions">
            <div className="oc-switch">{['SPY','QQQ'].map(t=><button key={t} aria-pressed={t===symbol} onClick={()=>change(t)}>{t}</button>)}</div>
            <select aria-label="Watchlist options" value={entry&&view.listing||''} onChange={e=>change(e.target.value)}>
              <option value="" disabled>Watchlist</option>
              {[...listings].filter(([key])=>key.includes(':')).map(([key,e])=><option key={key} value={key}>{e.symbol} · {e.exchange}</option>)}
            </select>
            <strong className="oc-spot">{usd(spot)}</strong>
            <small>{data.stock?.mode===2?'Frozen':data.stock?.mode>=3?'Delayed':'Underlying'} last{data.stock?.tradeTime?' · '+journalStamp(data.stock.tradeTime)+' '+zoneLabel:''}</small>
          </div>
          <div className="oc-source"><i className={status==='Live'?'green':'amber'}/>IBKR options · {status}
            {lastQuote>0&&<small title={journalStamp(lastQuote)+' '+zoneLabel}>Quote {displayDay(lastQuote)===displayDay(now)?clockTime(lastQuote,true):journalStamp(lastQuote)} {zoneLabel}</small>}</div>
        </div>
        {entry?<TradingPanels layout={displayLayout}>{{setup:<><SetupExplanation key={marketKey} symbol={symbol} result={setup}/>
        <LiveChecklist key={'checklist-'+marketKey} symbol={symbol} setup={setup} leg={active} clock={clock} now={now}/>
        </>,context:<>
        <ChainAlignment now={now}/>
        <SessionStats key={'stats-'+marketKey} data={intraday} symbol={symbol} now={now}/>
        <LevelDistance key={'distance-'+marketKey} roles={roles} stock={data.status==='ready'?data.stock:null} now={now}/>
        <ZeroDay rules={setup?.rules||null} roles={roles} key={'review-'+marketKey} marketKey={marketKey} flow={flow} symbol={symbol} chain={data} now={now} instrument={instrument} levelDate={sourceDate}
          setupData={frame==='2m'?setupData:null} onInspect={c=>{scrollToLeg.current=true;inspect(c.key);select(c.key);}}/>
        </>,chain:<>
        <div className="oc-line oc-expiry">
          <div className="oc-actions">
            {[0,1].map(n=>{const day=addDays(clock.today,n);return <button key={day} disabled={!dates.includes(day)}
              className="oc-date" aria-pressed={day===expiry} title={dates.includes(day)?date(day):'No listed expiration for '+date(day)}
              onClick={()=>change(marketKey,day)}>{n}DTE</button>;})}
            <select aria-label="Expiration" value={expiry} disabled={!dates.length} onChange={e=>change(marketKey,e.target.value)}>
              {!dates.includes(expiry)&&<option value={expiry}>{expiry?date(expiry):'Expiration'}</option>}
              {dates.map(d=><option key={d} value={d}>{date(d)} · {dte(clock.today,d)}</option>)}
            </select>
          </div>
          {focused&&<div className="focus-jumps oc-switch">
            <button onClick={()=>top.current.querySelector('.oc-underlying')?.scrollIntoView({block:'start'})}>Jump to chart</button>
            <button onClick={()=>top.current.querySelector('.oc-strikes')?.scrollIntoView({block:'start'})}>Jump to chain</button>
          </div>}
          {!focused&&<button className="oc-date" aria-pressed={split} onClick={()=>{writeView(splitKey,!split);setSplit(!split);}}>Split view</button>}
          <ContractAlerts setup={setupAlerts} listings={listings} onOpen={target=>actions.current.open(target)} remote={remote} reload={reloadAlerts} active={active} rows={rows} clock={clock} now={now}/>
          <div className="oc-secondary-panels" hidden={focused||monitor}><ContractComparison askContract={askContract} frame={premiumFrame} extra={pinning.extra} key={JSON.stringify(view)} rows={rows} selected={selected} pins={pinning.pins} clock={clock} now={now} spot={spot}/></div>
          {!focused&&<ColumnEditor fields={custom} apply={next=>{
            writeView(customKey,next);setCustom(next);setMode('Custom');
            if(JSON.stringify(readView(customKey))!==JSON.stringify(next))setNotice('Column changes are temporary. Browser storage is unavailable.');
          }}/>}
          <div className="oc-switch">{[...Object.keys(columns),'Custom'].map(tab=><button key={tab} aria-pressed={mode===tab} onClick={()=>setMode(tab)}>{tab}</button>)}</div>
        </div>
        <div className={!monitor&&(focused||split)?'oc-chart-grid':undefined} data-position={!monitor&&(focused||split)?displayLayout.position:undefined}>
        {!monitor&&(focused||split)&&<ChainChart flow={flow} active={active} premium={premium?.frame===premiumFrame?premium:null} intraday={intraday} key={marketKey} marketKey={marketKey} entry={entry} roles={roles}/>}
        <div className="oc-strikes">
        {entry&&<ChainStudy key={marketKey} listing={marketKey} rows={data.cached?[]:matches||rows} chain={data} active={active} now={now} clock={clock}
          settings={{expiry,center,mode,sort,custom,filters:parsed,split}} restore={restorePreset}
          go={c=>{if(dates.includes(c.expiry))change(marketKey,c.expiry,c.strike,c.key);else setNotice('This favorite has no listed expiration.');}}
          pick={c=>{scrollToLeg.current=true;inspect(c.key);select(c.key);}}/>}
        {(mode==='Moves'||mode==='Custom'&&custom.some(k=>['1m','5m','15m'].includes(k)))&&
          <small className="oc-note">Bid/ask midpoint change over 1, 5 and 15 minutes · Observed while open · Dashes indicate a missing baseline or stale quote.</small>}
        <div className="oc-actions">
          <label>Sort this window <select value={sort} onChange={e=>changeSort(e.target.value)}>
            {Object.entries(chainSorts).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select></label>
          {sort.includes('-')&&<small>Live matches first · Volume and OI received within five minutes · Updates can reorder rows</small>}
        </div>
        <ContractFilters key={"filters-"+marketKey} symbol={symbol} values={criteria} count={matches?.length} total={rows.length}
          change={value=>setFilters(previous=>({...previous,[marketKey]:value}))}/>
        {matrixRows?.length===0&&<div className="oc-filter-empty">{parsed?'No live matches in this window.':'Check minimums, maximums and valid delta (0–1).'}
          <button className="text-button" onClick={()=>setFilters(old=>({...old,[marketKey]:{}}))}>Show all contracts</button></div>}
        {!!(matrixRows||rows).length&&<LiquidityMap rows={matrixRows||rows} clock={clock} now={now} selected={selected}
          pick={c=>{scrollToLeg.current=true;inspect(c.key);select(c.key);}}/>}
        {window.length>0&&matrixRows?.length!==0&&<Matrix order={order} sort={sort} moves={moves} custom={custom} matches={matrixRows} data={data} mode={mode} selected={selected} pick={c=>{scrollToLeg.current=true;inspect(c.key);select(c.key);}} clock={clock} now={now}/>}
        {data.status!=='ready'&&!data.cached&&<div className="oc-empty" role="status"><ChartLine size={28}/>
          <strong>{data.message||'Verifying '+symbol+' contracts with IBKR…'}</strong>
          {data.code&&<span>IBKR {data.code}</span>}
          <small>{data.status==='loading'?'Fetching the selected expiration, open interest and quotes.':data.status==='other'?'Use Refresh to switch the active window.':'Check Trader Workstation and the DESK connection, then refresh.'}</small>
          <a href="#settings/connections">Connections</a>
        </div>}
        {rows.length>0&&<details className="oc-liquidity-key">
          <summary>Liquidity markers</summary>
          <small>Amber marks a live contract with a spread above 5% of midpoint, fewer than 5 contracts at bid or ask, volume below 100, or open interest below 100. Select a contract for details. Sizes expire after 15 seconds and volume and OI after 5 minutes. Missing readings are excluded.</small>
        </details>}
        <div className="oc-line oc-foot">
          <small><i/> In the money · ATM = nearest strike to underlying last · OI = open interest · IV = model IV <MetricHelp topic="Options Chain"/></small>
          <div className="oc-actions">
            <button aria-label="Lower strikes" disabled={left<=0} onClick={()=>change(marketKey,expiry,strikes[Math.max(0,left-5)])}><CaretLeft/></button>
            <button disabled={!positive(spot)} onClick={()=>change(marketKey,expiry,closest(strikes,spot))}><Crosshair/>ATM</button>
            <button aria-label="Higher strikes" disabled={right<0||right>=strikes.length-1} onClick={()=>change(marketKey,expiry,strikes[Math.min(strikes.length-1,right+5)])}><CaretRight/></button>
            <select aria-label="Center strike" value="" disabled={!strikes.length} onChange={e=>change(marketKey,expiry,+e.target.value)}>
              <option value="" disabled>Find strike</option>{strikes.map(s=><option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>
        {rows.length>0&&<small className="oc-note">{data.cached?'Cached snapshot':rows.length+' verified contracts · '+live+' live'} · {status==='Frozen'?'Frozen quotes. ':''}
          {rows.length<window.length*2?'Partial window. Refresh to retry missing contracts. ':''}Select a call or put for details. Strikes vary by expiration. Width % uses the midpoint. DTE counts New York calendar days.</small>}
        </div></div>
        </>,details:<div className="oc-detail-anchor" ref={detail}>{active?<Selection desk={desk} askContract={askContract} onHistory={setPremium} leg={active} stock={data.stock} pinning={pinning} frame={premiumFrame} setFrame={setPremiumFrame} spot={spot} clock={clock} now={now} setup={setup} book={book} busy={busy||data.cached} save={save}
        review={value=>{setError('');review({...value,revision:book.revision});}}/>:
        selected&&data.status==='ready'?<p role="status">This contract could not be verified in the selected window.</p>:null}</div>}}
        </TradingPanels>:<p>Select a current watchlist listing, SPY or QQQ to review its contracts.</p>}
      </section>
      {notice&&<p role="status">{notice}</p>}
      {error&&!ticket&&<p role="alert">{error}</p>}
      <div hidden={focused||monitor} className="oc-secondary-panels">
      {!flowView&&summary&&entry&&!focused&&!monitor&&<CompactFlow chain={data} now={now} preference={preference}/>}
      <OptionFlow analysis={flowView&&entry?{preference,roles,listing:marketKey,notify:notifyFlow,
          ask:flowQuestion=>askContract({flowQuestion,listing:marketKey,symbol,frame:'2m'})}:null} flow={flow} refresh={()=>reloadFlow(n=>n+1)} chain={data} now={now}
        inspect={c=>{inspect(c.key);select(c.key);scrollToLeg.current=true;detail.current.scrollIntoView({block:'nearest'});}}
        review={r=>{change(r.key,r.expiry,r.strike);top.current.scrollIntoView();}}/>
      <Book book={book} save={save} busy={busy} now={now} listings={listings} load={c=>{change(c.listing||c.symbol,c.expiry,c.strike,c.key);top.current.scrollIntoView();}}/>
      </div>
    </div>
    {ticket&&<Ticket {...ticket} error={error} save={save} busy={busy||data.cached} cancel={()=>review(null)}/>}
  </div>;
}
