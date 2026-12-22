import {chainClock,contractLabel,quoteState,spread} from './option-chain.mjs';

export function contractSnapshot(leg,frame,at){
  const {symbol,listing,expiry,right,strike,bid,ask,bidAt,askAt,volume,volumeAt,oi,oiAt,mode,cached,issue}=leg;
  const {delta,gamma,theta,vega,iv,at:modelAt}=leg.model||{};
  return {key:leg.key,underlying:leg.model?.underlying,symbol,listing,expiry,right,strike,bid,ask,bidAt,askAt,volume,volumeAt,oi,oiAt,mode,cached:!!cached,issue:!!issue,
    delta,gamma,theta,vega,iv,modelAt,at,frame:frame==='1m'?'2m':frame,premiumFrame:frame};
}
export function contractSource(c){
  if(!c||typeof c.symbol!=='string'||!/^([A-Z][A-Z0-9.]{0,12})$/.test(c.symbol)||
    typeof c.expiry!=='string'||!/^\d{4}-\d\d-\d\d$/.test(c.expiry)||!['C','P'].includes(c.right)||
    !Number.isFinite(c.strike)||c.strike<=0||!Number.isFinite(c.at)||c.at<1e12||c.at>5e12||
    !['1m','2m','5m','15m'].includes(c.premiumFrame))return null;
  const width=spread(c);
  const stamp=t=>Number.isFinite(t)&&t>0&&t<5e12?new Date(t).toISOString():'time unavailable';
  const n=(v,p=3)=>Number.isFinite(v)?Number(v.toFixed(p)):'—';
  const state=quoteState(c,chainClock(c.at,c.symbol),c.at);
  return {id:'contract',title:contractLabel(c)+' · '+c.expiry,source:'Options Chain · browser snapshot',route:'options',asOf:stamp(c.at),
    status:state==='Live'?'ok':'partial',message:state+' at capture · '+c.premiumFrame+' premium chart. Historical snapshot only. Timestamps in UTC.',
    rows:[
      {title:'Bid / ask',detail:n(c.bid)+' / '+n(c.ask)+' · '+stamp(c.bidAt)+' / '+stamp(c.askAt)},
      {title:'Spread',detail:width?n(width.width)+' · '+n(width.percent,2)+'% of midpoint '+n(width.mid):'Unavailable'},
      {title:'Volume / open interest',detail:n(c.volume)+' / '+n(c.oi)+' · '+stamp(c.volumeAt)+' / '+stamp(c.oiAt)},
      {title:'Model · '+stamp(c.modelAt),detail:'Delta '+n(c.delta,4)+' · Gamma '+n(c.gamma,4)+' · Theta '+n(c.theta,4)+' · Vega '+n(c.vega,4)+' · IV '+(Number.isFinite(c.iv)?n(c.iv*100,2)+'%':'—')},
    ]};
}

export function sameContract(a,b){
  return !!a?.key&&a.key===b?.key&&['listing','symbol','right','expiry','strike'].every(k=>a[k]===b[k]);
}

export function contractReading(c){
  if(!c)return null;
  const clock=chainClock(c.at,c.symbol);
  if(c.expiry<clock.first||quoteState(c,clock,c.at)!=='Live')return null;
  const {mid,percent}=spread(c);
  const model=c.modelAt>=c.at-15000&&c.modelAt<=c.at+1000;
  const read=key=>model&&Number.isFinite(c[key])?c[key]:null;
  return {Underlying:read('underlying'),'Premium mid':mid,'Spread %':percent,Delta:read('delta'),Gamma:read('gamma'),
    Theta:read('theta'),Vega:read('vega'),'IV %':read('iv')==null?null:c.iv*100};
}

export function contractDelta(before,after){
  if(!sameContract(before,after))return null;
  const first=contractReading(before),last=contractReading(after);
  const reason=!last?'No fresh quote for this contract.':!first?'Earlier quote was unavailable.':
    chainClock(before.at).today!==chainClock(after.at).today?'Different sessions.':
    after.at<before.at||after.bidAt<before.bidAt||after.askAt<before.askAt?'Out-of-order quote.':null;
  if(reason)return {reason,at:before.at};
  const rows=Object.keys(last).map(label=>{
    const model=!['Premium mid','Spread %'].includes(label);
    return {label,old:first[label],value:model&&after.modelAt<before.modelAt?null:last[label]};
  });
  return {rows,at:before.at,drivers:premiumDrivers(before,after,first,last)};
}
export const readingText=v=>Number.isFinite(v)?String(+v.toFixed(4)):'—';

export function comparisonSource(items){
  if(!Array.isArray(items)||items.length<2||items.length>4||!items.every(contractSource)||
    new Set(items.map(c=>[c.listing||c.symbol,c.right,c.strike,c.expiry].join('|'))).size!==items.length)return null;
  const rows=items.map(c=>{
    const state=quoteState(c,chainClock(c.at,c.symbol),c.at);
    const values=contractReading(c);
    return {title:contractLabel(c)+' · '+c.expiry,detail:!values?state+' · No usable live quote':
      'Bid / ask '+readingText(c.bid)+' / '+readingText(c.ask)+' · '+Object.entries(values)
        .map(([k,v])=>k+' '+readingText(v)).join(' · ')+' · Volume '+readingText(c.volume)+' · OI '+readingText(c.oi)};
  });
  return {id:'comparison',title:'Contract comparison · '+items.length,source:'IBKR · browser snapshots',route:'options',
    status:items.every(contractReading)?'ok':'partial',asOf:new Date(Math.min(...items.map(c=>c.at))).toISOString(),
    message:'At capture only. Premium per share, spread as % of midpoint. Volume and open interest are reported totals. Dashes indicate missing or stale model data.',rows};
}

// Local Taylor approximation around the earlier quote. Never infer a driver
// from missing model data or count the spread as another midpoint component.
function premiumDrivers(a,b,first,last){
  const move=last['Premium mid']-first['Premium mid'];
  const elapsed=Math.min(b.bidAt,b.askAt)-Math.min(a.bidAt,a.askAt);
  const ordered=b.modelAt>=a.modelAt;
  const known=(...v)=>v.every(Number.isFinite);
  const ds=last.Underlying-first.Underlying;
  const spot=ordered&&known(first.Underlying,last.Underlying,first.Delta,first.Gamma)?
    first.Delta*ds+first.Gamma*ds*ds/2:null;
  const volatility=ordered&&known(first.Vega,first['IV %'],last['IV %'])?
    first.Vega*(last['IV %']-first['IV %']):null;
  const time=known(first.Theta)?first.Theta*elapsed/86400000:null;
  const residual=known(spot,volatility,time)?move-spot-volatility-time:null;
  return {move,spot,volatility,time,residual,minutes:elapsed/60000,width:(b.ask-b.bid)-(a.ask-a.bid)};
}
