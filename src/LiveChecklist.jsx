import {useDisplayTime} from './DisplayTime';
import {candleClock,setupChecklist} from './data/setup-checklist.mjs';
import './live-checklist.css';

export function LiveChecklist({symbol,setup,leg,clock,now}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const timer=candleClock(setup.timeframe,now);
  const late=timer.start>timer.open&&!(setup.through*1000>=timer.start);
  const items=setupChecklist(setup,leg,clock,now);
  return <section className="live-checks" aria-label={symbol+' live setup checklist'}>
    <header><strong>Setup checklist · {symbol}</strong>
      <span className="live-count">
        {timer.end&&<small>{setup.timeframe} close in</small>}<b>{timer.label}</b>
        {timer.end&&<small>· {clockTime(timer.end)} {zoneLabel} · {late?'Awaiting closed bar':'Forming'}</small>}
      </span>
      <small>{leg?leg.strike+' '+(leg.right==='C'?'Call':'Put')+' · '+leg.expiry:'Select a contract for volume and liquidity'}</small>
    </header>
    <dl>{items.map(item=><div key={item.name}>
      <dt>{item.name}</dt><dd data-state={item.tone}>{item.label}</dd>
    </div>)}</dl>
  </section>;
}
