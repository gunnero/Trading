import {useState} from 'react';
import {liquidityGrid} from './data/liquidity-map.mjs';
import {contractLabel} from './data/option-chain.mjs';
import './liquidity-map.css';

export function LiquidityMap({rows,clock,now,selected,pick}){
  const [open,set]=useState(false);
  const grid=open?liquidityGrid(rows,clock,now):[];
  return <details className="liquidity-map" onToggle={e=>set(e.currentTarget.open)}>
    <summary>Liquidity heatmap</summary>
    {open&&<>
      <p>Deeper color shows tighter spreads or larger sizes and volume across visible contracts. Amber marks spreads over 5%, sizes under 5 or volume under 100. Dashes indicate missing or stale data.</p>
      <div>{['C','P'].map(side=>{
        const data=grid.filter(r=>r.leg.right===side).sort((a,b)=>a.leg.strike-b.leg.strike);
        return <section key={side} data-side={side}>
          <header><b>{side==='C'?'Calls':'Puts'}</b><span>Spread</span><span>Bid size</span><span>Ask size</span><span>Vol.</span></header>
          {!data.length&&<p>No matches</p>}
          {data.map(({leg,cells})=><button key={leg.key} aria-pressed={selected===leg.key} onClick={()=>pick(leg)}>
            <b><span className="sr-only">Heatmap {contractLabel(leg)} · </span>{leg.strike}</b>
            {cells.map(({value,strength,caution},i)=><span key={i} title={caution?'Liquidity warning':undefined}
              className={caution?'lm-warn':''} style={value==null?undefined:{'--heat':(7+strength*31)+'%'}}>
              {value==null?'—':i===0?value.toFixed(2)+'%':value.toLocaleString('en-US')}</span>)}
          </button>)}
        </section>;
      })}</div>
      <small>IBKR · Spread as % of midpoint · Quote and sizes within 15 seconds · Volume within 5 minutes</small>
    </>}
  </details>;
}
