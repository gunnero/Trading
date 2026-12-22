import {useState} from 'react';
import {Modal} from './DeskModal';
import {useDisplayTime} from './DisplayTime';
import {tradingDay} from './data/market-session.mjs';
import {contractLabel,quoteState} from './data/option-chain.mjs';
import {scenario,scenarioGrid} from './data/option-scenarios.mjs';

const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format;
const fields=[['entry','Entry per share ($)'],['contracts','Contracts'],['fees','Total fees ($)'],['spot','Underlying ($)'],
  ['hours','Hours left to expiry'],['iv','Annual IV (%)'],['rate','Annual rate (%)'],['yieldPct','Dividend yield (%)']];
const tone=n=>n>0?'green':n<0?'red':'';

function Simulator({args}){
  const [move,setMove]=useState('1'),[points,setPoints]=useState('2'),[elapsed,setElapsed]=useState('0');
  const [metric,setMetric]=useState('value');
  const grid=scenarioGrid(args,{move:+move,points:+points,elapsed:elapsed===''?NaN:+elapsed});
  const expiry=elapsed!==''&&+elapsed===args.hours;
  return <>
    <div className="oc-calc-fields">
      <label>Price step (%)<input type="number" step="any" value={move} onChange={e=>setMove(e.target.value)}/></label>
      <label>IV step (points)<input type="number" step="any" disabled={expiry} value={points} onChange={e=>setPoints(e.target.value)}/></label>
      <label>Simulated time<input aria-label="Simulated hours elapsed" type="range" min="0" max={args.hours} step="any" value={elapsed} onChange={e=>setElapsed(e.target.value)}/></label>
      <label>Hours elapsed<input type="number" step="any" min="0" max={args.hours} value={elapsed} onChange={e=>setElapsed(e.target.value)}/></label>
    </div>
    <div className="oc-line">
      <div className="oc-switch">{[['value','Premium'],['change','Change'],['pnl','Net P/L']].map(([key,label])=>
        <button key={key} aria-pressed={key===metric} onClick={()=>setMetric(key)}>{label}</button>)}</div>
      <button className="button secondary" onClick={()=>setElapsed(String(args.hours))}>Jump to expiry</button>
    </div>
    {grid?<><p>{metric==='value'?'Estimated premium per share':metric==='change'?'Change per share from the starting model value':'Position P/L from entry after fees'} · {+grid.hours.toFixed(4)}h left</p>
      <div className="oc-matrix"><table aria-label="Contract scenarios">
        <thead><tr><th>Underlying</th>{grid.vols.map((iv,i)=><th key={i}>{iv===null?'At expiry':+iv.toFixed(3)+'% IV'}</th>)}</tr></thead>
        <tbody>{grid.rows.map(({spot,cells},i)=><tr key={i} className={i===2?'oc-base':''}>
          <th scope="row">{usd(spot)}</th>{cells.map((cell,j)=><td key={j} className={metric==='value'?'':tone(cell?.[metric])}>
            {cell?usd(cell[metric]):'—'}</td>)}</tr>)}</tbody>
      </table></div></>:<p role="status">Use a price step above 0 and below 50%, and elapsed time between 0 and {args.hours} hours. Before expiry, choose a positive IV step that keeps every IV above 0% and at most 1,000%.</p>}
  </>;
}

export function ProfitCalculator({leg,stock,clock,now}){
  const [input,set]=useState(null);
  const [simulate,setSimulate]=useState(false);
  const {journalStamp,zoneLabel}=useDisplayTime();
  function start(){
    setSimulate(false);
    const day=tradingDay(leg.expiry),end=Date.parse(['SPY','QQQ'].includes(leg.symbol)?day.optionsClose:day.close);
    const live=quoteState(leg,clock,now)==='Live';
    const fresh=t=>t>=now-15000&&t<=now+1000;
    set({side:'long',contracts:1,entry:live?leg.ask:'',spot:stock?.mode===1&&!stock.issue&&fresh(stock.tradeTime)?stock.last??'':'',
      hours:Number.isFinite(end)?Math.max(0,(end-now)/3600000).toFixed(2):'',
      iv:live&&fresh(leg.model?.at)&&leg.model.iv>0?(100*leg.model.iv).toFixed(2):'',
      baseSpot:stock?.mode===1&&!stock.issue&&fresh(stock.tradeTime)?stock.last:null,rate:0,yieldPct:0,fees:0,at:now});
  }
  const args=input&&{strike:leg.strike,right:leg.right,side:input.side,
    ...Object.fromEntries(fields.map(([key])=>[key,input[key]===''?NaN:Number(input[key])]))};
  const result=args&&scenario(args);
  return <>
    <button className="button secondary" onClick={start}>P/L calculator</button>
    {input&&<Modal title="P/L calculator" subtitle={contractLabel(leg)+' · '+leg.expiry+' · USD'} onClose={()=>set(null)} wide>
      <div className="oc-calc">
        <p>Hypothetical values · Inputs frozen at {journalStamp(input.at)} {zoneLabel}. Entry starts at the live ask when available. Set your own entry for a short position.</p>
        <div className="oc-switch">{['long','short'].map(side=><button key={side} aria-pressed={input.side===side}
          onClick={()=>{if(side!==input.side)set({...input,side,entry:''});}}>{side==='long'?'Long':'Short'}</button>)}</div>
        <div className="oc-calc-fields">{fields.map(([key,label])=><label key={key}>{label}
          <input type="number" step={key==='contracts'?1:'any'} value={input[key]??''} onChange={e=>set({...input,[key]:e.target.value})}/>
        </label>)}</div>
        {input.baseSpot>0&&<label>Underlying scenario · ±20%
          <input style={{width:'100%'}} type="range" aria-label="Simulated underlying price" min={input.baseSpot*.8} max={input.baseSpot*1.2} step=".01" value={input.spot||input.baseSpot}
            onChange={event=>set({...input,spot:event.target.value})}/></label>}
        {result?<><div className="oc-line"><strong>Model value {usd(result.value)} per share</strong>
          <output className={tone(result.pnl)}>P/L {usd(result.pnl)}</output></div>
          <div className="oc-switch">
            <button aria-pressed={!simulate} onClick={()=>setSimulate(false)}>P/L summary</button>
            <button aria-pressed={simulate} onClick={()=>setSimulate(true)}>Scenario simulator</button>
          </div>
          {simulate?<Simulator args={args}/>:<table><thead><tr><th>Underlying</th><th>At {args.hours}h left</th><th>At expiry</th></tr></thead>
          <tbody>{[-2,-1,0,1,2].map(n=>{
            const spot=args.spot*(1+n/100);
            const current=scenario({...args,spot}),end=scenario({...args,spot,hours:0});
            return <tr key={n} className={!n?'oc-base':''}><th>{usd(spot)} ({n>0?'+':''}{n}%)</th>
              {[current,end].map((r,i)=><td key={i} className={tone(r?.pnl)}>{r?usd(r.pnl):'—'}</td>)}</tr>;
          })}</tbody></table>}</>:<p role="status">Enter a positive price and entry, 1–10,000 whole contracts, 0–87,600 hours and nonnegative fees. Before expiry, enter IV above 0% up to 1,000%, a rate from −100% to 100% and a yield from 0% to 100%.</p>}
        <small>Black–Scholes–Merton estimate · European exercise · 365-day year · 100 shares per contract. Hours start from the scheduled session close on expiration day. Set hours to zero for intrinsic value. Rate, yield and fees start at zero. Early exercise, slippage and assignment are excluded. No order is submitted.</small>
      </div>
    </Modal>}
  </>;
}
