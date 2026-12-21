import {useState} from 'react';
import {pairMove} from './data/setup-checklist.mjs';
import {useDisplayTime} from './DisplayTime';
import {readView,writeView} from './useDeskView';

const key='trading-desk.pair-gap.v1';
const valid=n=>Number.isFinite(n)&&n>=.01&&n<=100;
const pct=n=>(n>0?'+':'')+n.toFixed(2)+'%';
export function PairMove({quotes,now}){
  const [limit,set]=useState(()=>{const n=readView(key);return valid(n)?n:.30;});
  const {clockTime,zoneLabel}=useDisplayTime();
  const p=pairMove(quotes,now,limit);
  return <details className="pair-move">
    <summary>{p.reason?'QQQ vs. SPY · '+p.reason:<>
      <b>QQQ {pct(p.qqq)}</b> · <b>SPY {pct(p.spy)}</b> · <strong className={p.opposite||p.wide?'amber':''}>
        {p.opposite&&'Opposite moves · '}{p.leader?p.leader+' leads by '+p.gap.toFixed(2)+' pp':'Even'}{p.wide&&' · Wide gap'}
      </strong></>}</summary>
    <div className="oc-line">
      <small>From previous close · IBKR{p.at&&' · Older trade '+clockTime(p.at,true)+' '+zoneLabel}</small>
      <label>Highlight gap (percentage points) <input type="number" min=".01" max="100" step=".01" defaultValue={limit}
        onChange={e=>{const n=e.target.valueAsNumber;if(valid(n)&&e.target.validity.valid){set(n);writeView(key,n);}}}
        onBlur={e=>{e.target.value=limit.toFixed(2);}}/></label>
    </div>
  </details>;
}
