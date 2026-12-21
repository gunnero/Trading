// Standard normal CDF, Abramowitz and Stegun 26.2.17.
function cdf(z){
  const x=Math.abs(z),t=1/(1+.2316419*x);
  const tail=Math.exp(-x*x/2)/Math.sqrt(2*Math.PI)*t*(.319381530+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
  return z<0?tail:1-tail;
}

// Black-Scholes-Merton with continuous annual rate and dividend yield.
// https://lorenzonaranjo.com/class-materials/derivatives/notes/options-dividend-yield.pdf
export function scenario({strike,right,spot,hours,iv,entry,contracts,fees,rate,yieldPct,side}){
  if(![strike,spot,hours,entry,contracts,fees].every(Number.isFinite)||strike<=0||spot<=0||entry<=0||
    !Number.isInteger(contracts)||contracts<1||contracts>10000||hours<0||hours>87600||fees<0||
    !['C','P'].includes(right)||!['long','short'].includes(side))return null;
  const sign=right==='C'?1:-1;
  let value=Math.max(0,sign*(spot-strike));
  if(hours>0){
    if(![rate,iv,yieldPct].every(Number.isFinite)||iv<=0||iv>1000||Math.abs(rate)>100||yieldPct<0||yieldPct>100)return null;
    const t=hours/8760,sigma=iv/100,r=rate/100,q=yieldPct/100,vol=sigma*Math.sqrt(t);
    const d1=(Math.log(spot/strike)+(r-q+sigma*sigma/2)*t)/vol,d2=d1-vol;
    value=Math.max(0,sign*(spot*Math.exp(-q*t)*cdf(sign*d1)-strike*Math.exp(-r*t)*cdf(sign*d2)));
  }
  const pnl=(side==='long'?1:-1)*(value-entry)*contracts*100-fees;
  return Number.isFinite(pnl)?{value,pnl}:null;
}

// Compare premiums with the initial theoretical value, and position P/L with the user's entry.
export function scenarioGrid(args,{move,points,elapsed}){
  const base=scenario(args);
  if(!base||![move,points,elapsed].every(Number.isFinite)||move<=0||move>=50||
    elapsed<0||elapsed>args.hours)return null;
  const hours=args.hours-elapsed;
  if(hours>0&&(points<=0||args.iv-points<=0||args.iv+points>1000))return null;
  const vols=hours?[args.iv-points,args.iv,args.iv+points]:[null];
  const rows=[2,1,0,-1,-2].map(n=>{
    const spot=args.spot*(1+n*move/100);
    const cells=vols.map(iv=>{
      const result=scenario({...args,spot,iv,hours});
      return result&&{...result,change:result.value-base.value};
    });
    return {spot,cells};
  });
  return {hours,vols,rows};
}
