import {setupChecklist} from './data/setup-checklist.mjs';
import './live-checklist.css';

export function LiveChecklist({symbol,setup,leg,clock,now}){
  const items=setupChecklist(setup,leg,clock,now);
  return <section className="live-checks" aria-label={symbol+' live setup checklist'}>
    <header><strong>Setup checklist · {symbol}</strong>
      <small>{leg?leg.strike+' '+(leg.right==='C'?'Call':'Put')+' · '+leg.expiry:'Select a contract for volume and liquidity'}</small>
    </header>
    <dl>{items.map(item=><div key={item.name}>
      <dt>{item.name}</dt><dd data-state={item.tone}>{item.label}</dd>
    </div>)}</dl>
  </section>;
}
