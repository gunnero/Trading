import {useDisplayTime} from './DisplayTime';
import {zoneText,zoneName} from './data/market';

const price=n=>Number.isFinite(n)?n.toFixed(2):'—';
export function EntrySnapshot({snapshot,side='entry'}){
  const {journalStamp,clockTime,zoneLabel}=useDisplayTime();
  if(!snapshot?.bars?.length)return null;
  const {bars,reference,zone}=snapshot;
  const low=Math.min(...bars.map(b=>b[3])),high=Math.max(...bars.map(b=>b[4]));
  const y=n=>15+(high-n)*130/Math.max(.001,high-low);
  const step=550/bars.length;
  return <details className="entry-capture">
    <summary>Saved {side} snapshot · {snapshot.listing} · 2m</summary>
    <p>Reconstructed from {snapshot.provider} · Saved {journalStamp(snapshot.savedAt)} {zoneLabel}. Completed candles through {clockTime(snapshot.through*1000,true)}.</p>
    <svg viewBox="0 0 630 170" role="img" aria-label={bars.length+' completed underlying candles before '+side+'. Last close '+price(reference.close)}>
      {zone&&zone.high>=low&&zone.low<=high&&<rect x="0" width="550" y={y(Math.min(zone.high,high))}
        height={Math.max(2,y(Math.max(zone.low,low))-y(Math.min(zone.high,high)))} fill="var(--primary)" opacity=".16"/>}
      {[high,(low+high)/2,low].map((n,i)=><g key={i}>
        <path d={'M0 '+y(n)+'h550'} stroke="var(--border)"/><text x="558" y={y(n)+5} fill="currentColor" fontSize="14">{price(n)}</text>
      </g>)}
      {bars.map(([at,o,c,l,h],i)=>{
        const x=(i+.5)*step,w=Math.min(16,step*.7),color=c>=o?'var(--green)':'var(--red)';
        return <g key={at}><title>{clockTime(at*1000)} · O {price(o)} H {price(h)} L {price(l)} C {price(c)}</title>
          <line x1={x} x2={x} y1={y(l)} y2={y(h)} stroke={color}/>
          <rect x={x-w/2} y={y(Math.max(o,c))} width={w} height={Math.max(1.4,Math.abs(y(c)-y(o)))} fill={color}/></g>;
      })}
      <text x="0" y="167" fill="currentColor">{clockTime(bars[0][0]*1000)}</text>
      <text x="550" textAnchor="end" y="167" fill="currentColor">{clockTime(snapshot.through*1000)}</text>
    </svg>
    <strong>{snapshot.headline}{zone?' · '+zoneName(zone.type)+' '+zoneText(zone):''}</strong>
    <p>Close {price(reference.close)} · EMA 9 / 21 {price(reference.ema9)} / {price(reference.ema21)} · VWAP {price(reference.vwap)}</p>
    <small>{snapshot.levels}</small>
  </details>;
}
