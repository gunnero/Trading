import {chainClock,contractLabel,quoteState,spread} from './option-chain.mjs';

export function contractSnapshot(leg,frame,at){
  const {symbol,listing,expiry,right,strike,bid,ask,bidAt,askAt,volume,volumeAt,oi,oiAt,mode,cached,issue}=leg;
  const {delta,gamma,theta,vega,iv,at:modelAt}=leg.model||{};
  return {symbol,listing,expiry,right,strike,bid,ask,bidAt,askAt,volume,volumeAt,oi,oiAt,mode,cached:!!cached,issue:!!issue,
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
