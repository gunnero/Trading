import {chainClock} from '../../src/data/option-chain.mjs';

export const openAt=Date.parse('2026-12-14T16:00:00Z');
export function sampleChain(symbol='SPY',expiry='2026-12-14',at=openAt,mode=1,center){
  const base=symbol==='SPY'?702:611;
  const strikes=Array.from({length:31},(_,i)=>base-15+i);
  const start=Math.max(0,Math.min(22,strikes.indexOf(center||base)-4));
  const window=strikes.slice(start,start+9);
  const contracts=window.flatMap(strike=>['C','P'].map(right=>{
    const value=(strike-base)*(right==='C'?-1:1);
    const bid=+(4.58+value*.5+Math.abs(value)*.28).toFixed(2);
    return {symbol,expiry,strike,right,mode,key:[symbol,expiry,strike,right].join('-'),bid,
      ask:+(bid+.03).toFixed(2),bidAt:at,askAt:at,askSize:15,bidSize:31,askSizeAt:at,bidSizeAt:at,oiAt:at,last:bid+.01,tradeTime:at,
      volume:1400+strike,oi:408+strike,model:{delta:(right==='C'?.51:-.49)+value*.023,gamma:.037,
        vega:.42,theta:-.97,underlying:base+.13,iv:.1933+value*.001,at}};
  }));
  return {status:'ready',clock:chainClock(at),serverTime:at,at,symbol,expiry,window,strikes,
    dates:['2026-12-14','2026-12-15','2026-12-18','2027-01-15'],stock:{last:base+.13,tradeTime:at,mode},contracts};
}
