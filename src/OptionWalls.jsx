import {useState} from 'react';
import {useOptions} from './useOptionChain';
import {useDisplayTime} from './DisplayTime';
import {formatPrice,zoneName,zoneText} from './data/market';
import {freshWindow,MIN_PAIRS,wallExpiries} from './data/option-walls.mjs';
import {moveSession,wallContext} from './data/daily-move.mjs';
import './option-walls.css';

const labels={today:'Today',next:'Next',weekly:'Weekly'};
const short=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const dateLabel=day=>short.format(Date.parse(day));
const name=side=>side==='call'?'Call wall':'Put wall';

export function useOptionWalls(active,extra){
  const path=extra?'walls?'+new URLSearchParams({symbol:extra.symbol,listing:extra.id}):'walls';
  const data=useOptions(active?path:null,0,15000);
  const [selected,select]=useState({});
  const [hidden,hide]=useState({});
  const now=Date.now();
  const target=active&&moveSession(now)?.target.day;
  function view(symbol,key=symbol){
    const entry=data.cache?.[key];
    const slots=wallExpiries(entry?.dates||[],now,symbol);
    const slot=slots[selected[key]]?selected[key]:slots.today&&slots.today===target?'today':slots.next?'next':slots.today?'today':'weekly';
    const expiry=slots[slot];
    const cached=entry?.windows?.[expiry];
    const snapshot=freshWindow(cached,symbol,expiry,now)&&(cached.listing||cached.symbol)===key?cached:null;
    const error=data.message||entry?.errors?.listing||entry?.errors?.[expiry];
    const message=error||(cached&&!snapshot?'Open interest expired. Waiting for a new reading.':
      entry?.dates.length&&!expiry?'No eligible expiration.':'Checking IBKR open interest…');
    return {symbol,key,stock:entry?.stock,slots,slot,expiry,snapshot,message,error,hidden:hidden[key],
      lines:hidden[key]?[]:snapshot?.walls||[],
      choose:value=>select(prev=>({...prev,[key]:value})),
      toggle:()=>hide(prev=>({...prev,[key]:!prev[key]}))};
  }
  return active?{SPY:view('SPY'),QQQ:view('QQQ'),...(extra&&{[extra.id]:view(extra.symbol,extra.id)})}:{};
}

function Expiration({view}){
  return <select aria-label={view.symbol+' wall expiration'} value={view.slot} onChange={event=>view.choose(event.target.value)}>
    {Object.entries(labels).map(([key,label])=><option key={key} value={key} disabled={!view.slots[key]}>
      {label} · {view.slots[key]?dateLabel(view.slots[key]):'Unavailable'}
    </option>)}
  </select>;
}

export function WallBar({view}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const {snapshot,expiry,hidden,symbol}=view;
  if(!expiry)return <div className="wall-bar"><strong>OI walls</strong><span>{view.message}</span></div>;
  return <div className="wall-bar" role="group" aria-label={symbol+' open interest overlays'}>
    <label><input type="checkbox" checked={!hidden} onChange={view.toggle}/>OI walls</label>
    <Expiration view={view}/>
    {snapshot?<>{snapshot.walls.map(w=><span key={w.side} className={'wall-'+w.side}>{name(w.side)} ${formatPrice(w.strike)}</span>)}
      {!snapshot.walls.length&&<span>{snapshot.count<MIN_PAIRS?'Limited coverage':'No distinct walls'}</span>}
      <span>IBKR · {snapshot.count}/{snapshot.total} paired · {snapshot.frozen?'Frozen · ':''}{view.error?'Cached · ':''}{clockStamp(snapshot.oldest)} {zoneLabel}</span>
    </>:<span>{view.message}</span>}
  </div>;
}

export function WallSummary({view}){
  const {snapshot,expiry}=view;
  if(!snapshot?.walls.length)return null;
  return <span className="wall-summary">
    OI · {dateLabel(expiry)}
    {snapshot.walls.map(w=><span key={w.side} className={'wall-'+w.side}>{name(w.side)} ${formatPrice(w.strike)}</span>)}
    {snapshot.frozen&&<span>Frozen</span>}{view.error&&<span>Cached</span>}
  </span>;
}

export function WallDetails({view,context}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const {snapshot,expiry,symbol}=view;
  return <section className="wall-details" aria-label={symbol+' option walls'}>
    <div className="wall-head"><strong>Open interest walls</strong>{expiry&&<Expiration view={view}/>}</div>
    {snapshot?<><p>IBKR · {expiry} · {snapshot.count}/{snapshot.total} paired strikes · ${formatPrice(snapshot.low)}–${formatPrice(snapshot.high)}
      {' · '}{snapshot.frozen?'Frozen · ':''}{view.error?'Cached · ':''}received from {clockStamp(snapshot.oldest)} {zoneLabel}</p>
      <div className="wall-pair">{['call','put'].map(side=>{
        const wall=snapshot.walls.find(w=>w.side===side);
        const info=wall&&wallContext(wall,{...context,frozen:snapshot.frozen,expiry});
        return <div className={'wall-item wall-'+side} key={side}>
          <div><strong>{name(side)} {wall&&' $'+formatPrice(wall.strike)}</strong><span>{snapshot[side+'s'].toLocaleString()} total {side}s</span></div>
          {!wall?<p>{snapshot.count<MIN_PAIRS?'Too few paired strikes':'No distinct concentration'}</p>:<>
            <p>{wall.oi.toLocaleString()} at strike · {wall.multiple.toFixed(1)}× median · {info.position}</p>
            <p>{info.matches===null?'Current zones unavailable':!info.matches.length?'No zone overlap':
              info.matches.map(z=>zoneName(z.type)+' '+zoneText(z)).join(' · ')}</p>
            <p><strong>2m · {info.entry}</strong>{info.setup?.confirmedAt&&' · '+clockStamp(info.setup.confirmedAt*1000)+' '+zoneLabel}</p>
          </>}
        </div>;
      })}</div>
    </>:<p>{view.message}</p>}
    {snapshot&&view.error&&<p>{view.error}</p>}
    <p>Each wall is the unique highest open interest on its side, at least twice the median of the other strikes. Requires {MIN_PAIRS} paired strikes in the near-money window. Weekly uses the last trading day of the week. Range compares each strike to one session’s estimate. Expirations may coincide.</p>
    <p>These are potential levels. The 2m check requires a break after detection, a separate closed retest and EMA/VWAP agreement. It runs separately from your saved zones.</p>
  </section>;
}
