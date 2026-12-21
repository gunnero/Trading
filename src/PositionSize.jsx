import {useState} from 'react';
import {Modal} from './DeskModal';
import {contractLabel,quoteState} from './data/option-chain.mjs';
import {positionSize} from './data/position-size.mjs';

const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format;
const fields=[['entry','Entry premium ($)'],['stop','Stop premium ($)'],['budget','Risk budget ($)'],['fees','Round-trip fees per contract ($)']];
export function PositionSize({leg,clock,now}){
  const [plan,set]=useState(null);
  function start(side){
    const quote=side==='long'?leg.ask:leg.bid;
    const entry=quoteState(leg,clock,now)==='Live'?quote:'';
    set({side,entry,stop:'',budget:plan?.budget??'',fees:plan?.fees??0});
  }
  const result=plan&&positionSize(plan);
  return <>
    <button className="button secondary" onClick={()=>start('long')}>Position size</button>
    {plan&&<Modal title="Position size" subtitle={contractLabel(leg)+' · '+leg.expiry+' · USD'} onClose={()=>set(null)}>
      <div className="oc-calc">
        <div className="oc-switch">{['long','short'].map(side=><button key={side} aria-pressed={side===plan.side}
          onClick={()=>{if(side!==plan.side)start(side);}}>{side==='long'?'Long':'Short'}</button>)}</div>
        <small>Use option prices per share. Entry starts at the live {plan.side==='long'?'ask':'bid'} when available and stays fixed until edited.</small>
        <div className="oc-calc-fields">{fields.map(([key,label])=><label key={key}>{label}
          <input type="number" min="0" step={['entry','stop'].includes(key)?.0001:.01} value={plan[key]} onChange={e=>set({...plan,[key]:e.target.value})}/>
        </label>)}</div>
        {result?<>
          <output>{result.quantity.toLocaleString('en-US')} {result.quantity===1?'contract':'contracts'}</output>
          {!result.quantity&&<strong className="amber">One contract exceeds your budget.</strong>}
          <div className="oc-line"><span>Loss per contract at stop</span><strong>{money(result.perContract)}</strong></div>
          <div className="oc-line"><span>Estimated loss at stop</span><strong>{money(result.loss)}</strong></div>
          <div className="oc-line"><span>Unused budget</span><strong>{money(result.unused)}</strong></div>
          <div className="oc-line"><span>Entry premium {plan.side==='long'?'paid':'received'}</span><strong>{money(result.premium)}</strong></div>
        </>:<p role="status">Enter a positive entry and budget, a stop {plan.side==='long'?'below':'above'} entry and nonnegative fees. Use up to four decimals for premiums and two for cash.</p>}
        <small>Hypothetical stop fill at your price · 100 shares per contract. Actual losses can exceed this estimate. Excludes slippage, margin and assignment. No orders are sent.</small>
      </div>
    </Modal>}
  </>;
}
