import {useEffect,useMemo,useRef,useState} from 'react';
import {GridChart} from './Charts';
import {useDisplayTime} from './DisplayTime';
import {isEquityKey} from './data/instruments.mjs';
import {formatPrice,zoneName,zoneText} from './data/market';
import {chartReviewSeries,deskFrameLabels,reviewLevelSheet,reviewZone} from './data/desk-review.mjs';
import {DeskStrategyReplay} from './DeskStrategyReplay';

const draftFrame = frame => Object.hasOwn(deskFrameLabels,frame);
const ticker = key => key.split(':').at(-1);

export function DeskReview({target,data,drafts,onReviewLevels,focusSource}) {
  const panel=useRef(null);
  const [expanded,setExpanded] = useState(false);
  const [selected,setSelected] = useState(data.reviewCharts[0].id);
  const [mode,setMode] = useState('chart');
  const [edits,setEdits] = useState({});
  const [replayZone,setReplayZone] = useState(null);
  const chart = data.reviewCharts.find(item=>item.id===selected);
  const symbol = ticker(chart.key);
  const source = data.sources.find(item=>item.id===selected);
  const quote = data.sources.find(item=>item.id==='quotes')?.rows
    .find(row=>row.title.startsWith(symbol+' · '));
  const fundamentals = data.sources.find(item=>item.id==='company-'+symbol.toLowerCase());
  const filings = data.sources.find(item=>item.id==='filings-'+symbol.toLowerCase());
  const setup = data.sources.find(item=>item.id==='setups')?.rows.find(row=>row.title.startsWith(symbol+' · '));
  const original = drafts.find(item=>item.frame===chart.frame && item.key===chart.key)?.zones;
  const inputs = edits[selected] || original || [];
  const saveInputs = next => setEdits(current=>({...current,[selected]:next}));

  useEffect(()=>{
    if(!target||!panel.current)return;
    setSelected(target.id);
    setMode('chart');
    panel.current.open=true;
    requestAnimationFrame(()=>{
      panel.current?.querySelector('summary')?.focus({preventScroll:true});
      panel.current?.scrollIntoView({block:'nearest'});
    });
  },[target]);
  return <details ref={panel} className="desk-ai-card desk-review"  onToggle={event=>setExpanded(event.currentTarget.open)}>
    <summary>{symbol} chart review</summary>
    {expanded && <>
      {quote && <p className="desk-review-quote"><strong>{quote.title}</strong><span>{quote.detail}</span></p>}
      {setup && <p className="desk-review-quote"><strong>{setup.title}</strong><span>Saved-level scan · {setup.detail}</span></p>}
      <div className="desk-review-toolbar">
        <label>Chart <select aria-label="Chart timeframe" value={selected} onChange={event=>{setSelected(event.target.value);setReplayZone(null);}}>
          {data.reviewCharts.map(item=><option key={item.id} value={item.id}>{ticker(item.key)} · {deskFrameLabels[item.frame] || item.frame}</option>)}
        </select></label>
        {fundamentals && <button type="button" className="button secondary" onClick={()=>focusSource(fundamentals.id)}>Fundamentals</button>}
        {!!filings?.rows.length && <button type="button" className="button secondary" onClick={()=>focusSource(filings.id)}>SEC filings</button>}
        {isEquityKey(chart.key) && <button type="button" className="button secondary" aria-pressed={mode==='replay'}
          onClick={()=>setMode(mode==='replay'?'chart':'replay')}>{mode==='replay'?'Back to chart':'Replay break and retest'}</button>}
      </div>
      {mode==='replay' && isEquityKey(chart.key)
        ? <DeskStrategyReplay key={selected} listing={chart.key} symbol={symbol} initialDay={chart.candles.at(-1)?.sessionDate || data.day} initialZone={replayZone}/>
        : <ReviewChart target={target?.id===selected?target:null} key={selected} chart={chart} source={source} symbol={symbol} day={data.day} inputs={inputs}
          onEdit={saveInputs} onReset={()=>saveInputs(original || [])} onReviewLevels={onReviewLevels}
          onReplay={zone=>{setReplayZone(zone);setMode('replay');}}/>}
    </>}
  </details>;
}

function ReviewChart({target,chart,source,symbol,day,inputs,onEdit,onReset,onReviewLevels,onReplay}) {
  const {clockStamp,zoneLabel}=useDisplayTime();
  const [selected,setSelected] = useState(0);
  const [fitLevels,setFitLevels] = useState(true);
  const [inspect,highlight]=useState(target?.at||'');
  useEffect(()=>{if(target)highlight(target.at);},[target]);
  const bar=chart.candles.find(row=>row.at===inspect);
  const {candles,indicators} = useMemo(()=>chartReviewSeries(chart),[chart]);
  const zones = inputs.flatMap((input,index)=> {
    const zone=reviewZone(input);
    return zone?[{...zone,index}]:[];
  });
  const focusZone=zones.find(zone=>zone.index===selected);
  const input=inputs[selected];
  const anchorTimes=input?.first?[input.first,input.second].filter(Boolean):[];
  const anchors=chart.candles.filter(bar=>anchorTimes.includes(bar.at));
  const change = (name,value) => onEdit(inputs.map((item,index)=>index===selected?{...item,[name]:value,edited:true}:item));
  const sheet=reviewLevelSheet(day,symbol,chart.frame,inputs);
  const canEdit=isEquityKey(chart.key)&&draftFrame(chart.frame);

  return <div className="desk-review-body">
    <p className="desk-ai-muted">{source?.message || chart.provider} · Candles captured with this review.</p>
    {zones.length>0 && <label className="desk-ai-checkbox"><input type="checkbox" checked={fitLevels} onChange={event=>setFitLevels(event.target.checked)}/> Fit draft zones</label>}
    <label>Highlight candle <select value={inspect} onChange={e=>highlight(e.target.value)}>
      <option value="">Draft anchors</option>
      {[...chart.candles].reverse().map(row=><option key={row.at} value={row.at}>{clockStamp(row.at)} {zoneLabel}</option>)}
    </select></label>
    {bar&&<p>{bar.status} · Close {bar.close} · EMA 9 {bar.indicators?.ema9??'—'} · EMA 21 {bar.indicators?.ema21??'—'} · VWAP {bar.indicators?.vwap??'—'}</p>}
    <GridChart symbol={symbol} timeframe={chart.frame} provider={chart.provider} candles={candles} indicators={indicators}
      instrument={{zones}} fitLevels={fitLevels} focusZone={focusZone} anchorTimes={bar?[bar.at]:anchorTimes}
      onZoneSelect={zone=>setSelected(zone.index)}/>
    {canEdit && <>
      <div className="desk-review-toolbar" role="group" aria-label="Draft zones">
        {inputs.map((item,index)=><button type="button" key={index} className="button secondary" aria-pressed={index===selected}
          onClick={()=>setSelected(index)}>{zoneName(item.type)} {reviewZone(item)?zoneText(reviewZone(item)):'draft'}</button>)}
        <button type="button" className="button secondary" disabled={inputs.length>=8} onClick={()=>{
          onEdit([...inputs,{type:'S',low:'',high:'',edited:true}]);setSelected(inputs.length);
        }}>Add zone</button>
      </div>
      {input && <fieldset className="desk-review-editor">
        <legend>{input.edited?'Edited zone':'Draft zone'}</legend>
        <div className="desk-review-toolbar">
          <label>Type <select value={input.type} onChange={event=>change('type',event.target.value)}>
            <option value="S">Supply</option><option value="D">Demand</option><option value="G">Gap</option>
          </select></label>
          <label>Low <input type="number" min="0" step="any" value={input.low} onChange={event=>change('low',event.target.value)}/></label>
          <label>High <input type="number" min="0" step="any" value={input.high} onChange={event=>change('high',event.target.value)}/></label>
        </div>
        {!focusZone && <p className="desk-ai-muted">Enter positive prices with low at or below high.</p>}
        {input.reason && <p>{input.edited?'Original reason. ':''}{input.reason}</p>}
        {anchorTimes.length>0 && <div className="desk-review-anchors">
          <p className="desk-ai-muted">Original candle anchors {Array.from(new Set(anchorTimes)).map(at=>clockStamp(at)).join(' / ')} {zoneLabel}</p>
          {anchors.map(bar=><p key={bar.at} className="desk-ai-muted">
            {clockStamp(bar.at)} · Open {formatPrice(bar.open)} · High {formatPrice(bar.high)} · Low {formatPrice(bar.low)} · Close {formatPrice(bar.close)}
          </p>)}
        </div>}
        <div className="desk-review-toolbar">
          <button type="button" className="button secondary" onClick={()=>{
            onEdit(inputs.filter((_,index)=>index!==selected));setSelected(Math.max(0,selected-1));
          }}>Remove draft zone</button>
          {focusZone?.type!=='G' && <button type="button" className="button secondary" disabled={!focusZone} onClick={()=>onReplay(focusZone)}>Use zone in replay</button>}
        </div>
      </fieldset>}
      {inputs.length>0 && <div className="desk-review-toolbar">
        <button type="button" className="button secondary" onClick={()=>{onReset();setSelected(0);}}>Reset draft</button>
        <button type="button" className="button primary" disabled={!sheet} onClick={()=>onReviewLevels(sheet)}>Review import</button>
      </div>}
      {inputs.length>0 && <p className="desk-ai-muted">Review import opens a preview. Confirming the import replaces the saved row for {symbol}.</p>}
    </>}
  </div>;
}
