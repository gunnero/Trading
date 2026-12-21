import {useState} from 'react';
import {BookOpen,CaretDown,CaretRight,Sliders,ChartLine,ListChecks} from '@phosphor-icons/react';
import {TIMEFRAMES} from './data/candles';
import {formatPrice} from './data/market';
import {useMarketQuotes,useMarketChart} from './useMarketData';
import {useDisplayTime} from './DisplayTime';
import {Sparkline} from './Sparkline';

const empty=[];
const labels={D:'Daily',W:'Weekly',M:'Monthly'};
const describe=frame=>labels[frame]||frame.replace('m',' min').replace('h',' hr');
export function ChartPicker({view,change,initial,extra}){
  return <div className="ask-pickers">
    <label><select aria-label="Session ticker" value={view.key} onChange={e=>change({...view,key:e.target.value})}>
      {[...new Set(['QQQ','SPY',initial?.key,view.key].filter(Boolean))].map(k=><option key={k} value={k}>{k.split(':').at(-1)}</option>)}
    </select><CaretDown/></label>
    <label><select aria-label="Session interval" value={view.frame} onChange={e=>change({...view,frame:e.target.value})}>
      {TIMEFRAMES.map(f=><option key={f}>{f}</option>)}
    </select><CaretDown/></label>
    {extra}
  </div>;
}

export function SessionContext({view,lesson,playbook,setupInterval}){
  const {clockTime,displayDay,clockStamp}=useDisplayTime();
  const reading=useMarketQuotes(empty,false,[view.key],true,false,{view:'overview'})[view.key];
  const chart=useMarketChart(view.key,view.frame,true,60000,{view:'overview'});
  const points=(chart.candles||[]).slice(-72).map(bar=>bar.ohlc?.[1]);
  const quote=reading?.quote;
  const stamp=quote?.observedAt;
  const chartSource=chart.provider||chart.source?.name;
  const chartNote=[chartSource&&chartSource!==quote?.provider?chartSource:null,chart.status==='stale'?'Cached':chart.liveFallback?'Delayed fallback':null].filter(Boolean);
  const [rules,showRules]=useState(false);
  return <aside className="ask-context" aria-label="Session context">
    <h2>Session context</h2>
    <div className="ask-quote"><strong>{view.key.split(':').at(-1)}</strong><span>{quote?formatPrice(quote.price):'—'}</span></div>
    {points.length>1?<Sparkline data={points} tone={points.at(-1)<points[0]?'red':'green'}/>:<p>{chart.status==='loading'?'Loading history…':'History unavailable'}</p>}
    {points.length>1&&chartNote.length>0&&<small>Chart · {chartNote.join(' · ')}</small>}
    <dl>
      <div><dt>Timeframe</dt><dd>{describe(view.frame)}</dd></div>
      <div><dt>Price source</dt><dd>{quote?.provider||(reading?.status==='loading'?'Loading…':'Unavailable')}</dd></div>
      <div><dt>Last update</dt><dd>{stamp?(displayDay(stamp)===displayDay(Date.now())?clockTime(stamp):clockStamp(stamp)):'—'}</dd></div>
    </dl>
    {quote&&(reading.status==='stale'||!quote.live)&&<small>{reading.status==='stale'?'Cached quote':'May be delayed'} · {quote.sessionDate}</small>}
    <section>
      <div><BookOpen/>Active playbook</div>
      <strong>{lesson?.title||'Break and retest'}</strong>
      <button type="button" aria-expanded={rules} onClick={()=>showRules(!rules)}>{rules?'Hide rules':'View rules'}</button>
      {rules&&<div className="ask-rules">
        <p>{lesson?.rules||lesson?.levelMethod||'A candle must close beyond the full zone. A later candle must test the zone and close back on the breakout side. Check EMA 9/21 and VWAP alignment.'}</p>
        <p>Setup scan · {setupInterval==='source'?'Level source interval':describe(setupInterval)}. Chart interval is independent.</p>
        <button type="button" onClick={playbook}>Manage playbook</button>
      </div>}
    </section>
  </aside>;
}

export function QuickReviews({view,fill}){
  const symbol=view.key.split(':').at(-1),frame=labels[view.frame]||view.frame;
  const items=[
    [Sliders,'Check the retest','Review the last closed candle','Check the '+symbol+' break and retest setup and my current chart on '+frame+'. What has closed and what is still missing?'],
    [ChartLine,'Compare QQQ and SPY','See where they diverged','Compare QQQ and SPY charts on '+frame+'. Where did price action and momentum diverge?'],
    [ListChecks,'Review my trades','Check today’s entries against my rules','Coach me on my trades today. Which entries missed the break and retest?']
  ];
  return <section className="ask-quick"><h2>Quick reviews</h2>
    {items.map(([Icon,title,hint,prompt])=><button type="button" key={title} onClick={()=>fill(prompt)}>
      <Icon/><span><strong>{title}</strong><small>{hint}</small></span><CaretRight/>
    </button>)}
  </section>;
}
