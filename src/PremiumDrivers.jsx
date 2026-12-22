const dollars=n=>Number.isFinite(n)?(n>0?'+':'')+n.toFixed(4):'—';
export function PremiumDrivers({drivers}){
  if(!drivers)return null;
  const {move,spot,volatility,time,residual,width,minutes}=drivers;
  const values=[['Underlying',spot],['IV',volatility],['Time',time],['Unexplained',residual]];
  const largest=values.slice(0,3).filter(([,v])=>Number.isFinite(v)&&v*move>0).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))[0];
  return <details className="premium-drivers">
    <summary>Explain premium move · {dollars(move)} USD</summary>
    <p>{largest?largest[0]+' had the largest estimated effect in that direction.':'No matching driver identified.'} Spread {width>0?'widened':width<0?'narrowed':'unchanged'} ({dollars(width)} USD).</p>
    <dl>{values.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{dollars(v)}</dd></div>)}</dl>
    <small>Midpoint change per share over {minutes.toFixed(1)} min. Estimates use initial delta, gamma, vega and daily theta. Missing inputs stay blank. Spread is separate. These estimates cannot establish cause or execution price.</small>
  </details>;
}
