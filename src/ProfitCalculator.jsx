import {useState} from 'react';
import {Modal} from './DeskModal';
import {useDisplayTime} from './DisplayTime';
import {tradingDay} from './data/market-session.mjs';
import {contractLabel,quoteState} from './data/option-chain.mjs';
import {scenario} from './data/option-scenarios.mjs';

const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format;
const fields=[['entry','Entry per share ($)'],['contracts','Contracts'],['fees','Total fees ($)'],['spot','Underlying ($)'],
  ['hours','Hours left to expiry'],['iv','Annual IV (%)'],['rate','Annual rate (%)'],['yieldPct','Dividend yield (%)']];
const tone=n=>n>0?'green':n<0?'red':'';

export function ProfitCalculator({leg,stock,clock,now}){
  const [input,set]=useState(null);
  const {journalStamp,zoneLabel}=useDisplayTime();
  function start(){
    const day=tradingDay(leg.expiry),end=Date.parse(['SPY','QQQ'].includes(leg.symbol)?day.optionsClose:day.close);
    const live=quoteState(leg,clock,now)==='Live';
    const fresh=t=>t>=now-15000&&t<=now+1000;
    set({side:'long',contracts:1,entry:live?leg.ask:'',spot:stock?.mode===1&&!stock.issue&&fresh(stock.tradeTime)?stock.last??'':'',
      hours:Number.isFinite(end)?Math.max(0,(end-now)/3600000).toFixed(2):'',
      iv:live&&fresh(leg.model?.at)&&leg.model.iv>0?(100*leg.model.iv).toFixed(2):'',
      rate:0,yieldPct:0,fees:0,at:now});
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
        {result?<><div className="oc-line"><strong>Model value {usd(result.value)} per share</strong>
          <output className={tone(result.pnl)}>P/L {usd(result.pnl)}</output></div>
          <table><thead><tr><th>Underlying</th><th>At {args.hours}h left</th><th>At expiry</th></tr></thead>
          <tbody>{[-2,-1,0,1,2].map(n=>{
            const spot=args.spot*(1+n/100);
            const current=scenario({...args,spot}),end=scenario({...args,spot,hours:0});
            return <tr key={n} className={!n?'oc-base':''}><th>{usd(spot)} ({n>0?'+':''}{n}%)</th>
              {[current,end].map((r,i)=><td key={i} className={tone(r?.pnl)}>{r?usd(r.pnl):'—'}</td>)}</tr>;
          })}</tbody></table></>:<p role="status">Enter a positive price and entry, 1–10,000 whole contracts and nonnegative hours and fees. Before expiry, supply positive IV and annual rates.</p>}
        <small>Black–Scholes–Merton estimate · European exercise · 365-day year · 100 shares per contract. Hours start from the scheduled session close on expiration day. Set hours to zero for intrinsic value. Rate, yield and fees start at zero. Early exercise, slippage and assignment are excluded. No order is submitted.</small>
      </div>
    </Modal>}
  </>;
}
