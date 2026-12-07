import {useChartPalette} from './appearance';
import {useDisplayTime} from './DisplayTime';
import {useEffect,useMemo,useRef,useState} from 'react';
import * as echarts from 'echarts/core';
import {BarChart,CandlestickChart,LineChart,CustomChart} from 'echarts/charts';
import {GridComponent,TooltipComponent,DataZoomComponent,MarkLineComponent,MarkAreaComponent} from 'echarts/components';
import {CanvasRenderer} from 'echarts/renderers';
import {ArrowUp,ArrowDown,Plus,Minus,ArrowsOutSimple,Hand,SkipBack,SkipForward,CaretLeft,CaretRight,Play,Pause} from '@phosphor-icons/react';
import {money,optionPremium} from './data/journal.mjs';
import {fillSide,replayFillPoint,replayFrameMs,tradeAxisRange,tradeReplayRanges} from './data/journal-chart.mjs';
import {cfdFillPrice} from './data/trading212-cfd.mjs';
import {ribbonSegments} from './data/indicators.mjs';
echarts.use([BarChart,CandlestickChart,LineChart,CustomChart,GridComponent,TooltipComponent,DataZoomComponent,MarkLineComponent,MarkAreaComponent,CanvasRenderer]);
const overlaySeries = palette => [['ema9','9 EMA',palette.chartEma],['ema21','21 EMA','#a09ba9'],['vwap','Session VWAP',palette.chartVwap],['pdh','Previous high','#4caf50'],['pdl','Previous low','#ef3e52'],['pdc','Previous close','#9e7c08'],['sma20','20 SMA · 1D','#0b829d'],['sma50','50 SMA · 1D','#9e7c08'],['sma100','100 SMA · 1D','#16834d'],['sma200','200 SMA · 1D','#ef3e52']];
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const compactVolume=new Intl.NumberFormat('en',{notation:'compact'});
export default function JournalTradeCanvas({trade,candles:history,markers:executions,timeframe,levels,observedThrough,option=false,cfd=false,journal,provider}){
  const palette = useChartPalette();
  const overlays = useMemo(() => overlaySeries(palette), [palette]);
  const {clockTime,journalStamp,zoneLabel,displayDay}=useDisplayTime();
  const node=useRef(),engine=useRef(),[interact,setInteract]=useState(()=>matchMedia('(pointer:fine)').matches);
  const [showIndicators,setShowIndicators]=useState(!option&&!cfd),[showLevels,setShowLevels]=useState(!option&&!cfd),viewport=useRef(null);
  const [showEvents,setShowEvents]=useState(true),[showVolume,setShowVolume]=useState(true);
  const volumeLabel=option?'Contract volume':'Share volume';
  const fillPrice=kind=>cfd?cfdFillPrice(trade,kind):optionPremium(kind==='entry'?trade.entryPrice:trade.exitPrice);
  const axis=useMemo(()=>tradeAxisRange(trade,history,timeframe),[trade,history,timeframe]);
  const {viewport:home,playback}=useMemo(()=>tradeReplayRanges(trade,history,timeframe),[trade,history,timeframe]);
  const focusPadding=replayFrameMs(timeframe)*5;
  const steps=useMemo(()=>cfd&&timeframe==='D'?[]:history.filter(c=>c.end*1000>playback[0]&&c.timestamp*1000<playback[1]&&!c.partial&&c.end<=observedThrough),[history,playback,observedThrough,cfd,timeframe]);
  const [cursor,setCursor]=useState(null),[playing,setPlaying]=useState(false);
  const last=steps.length-1,index=cursor===null?last:Math.min(cursor,last);
  const cutoff=cursor===null?null:steps[index]?.end;
  const candles=useMemo(()=>cutoff==null?history:history.filter(c=>c.end<=cutoff&&!c.partial),[history,cutoff]);
  const markers=useMemo(()=>cutoff==null?executions:executions.filter(m=>m.time<=cutoff&&(!m.bar||m.bar.end<=cutoff&&!m.bar.partial)),[executions,cutoff]);
  function seek(next){
    setPlaying(false);
    viewport.current=home;
    setCursor(Math.max(0,Math.min(last,next)));
  }
  function togglePlay(){
    if(playing){setPlaying(false);return;}
    viewport.current=home;
    if(cursor===null||index===last)setCursor(0);
    setPlaying(true);
  }
  function focus(kind){
    const marker=executions.find(m=>m.kind===kind);
    if(!marker)return;
    const time=marker.time*1000;
    const range=[Math.max(axis[0],time-focusPadding),Math.min(axis[1],time+focusPadding)];
    setPlaying(false);
    setShowEvents(true);
    if(cutoff!=null){
      const target=steps.findIndex(c=>c.timestamp===marker.bar?.timestamp);
      setCursor(target<0?null:target);
    }
    viewport.current=range;
    engine.current?.dispatchAction({type:'dataZoom',startValue:range[0],endValue:range[1]});
  }
  useEffect(()=>{
    if(!playing)return;
    if(index>=last){setPlaying(false);return;}
    const timer=setTimeout(()=>setCursor(index+1),650);
    return ()=>clearTimeout(timer);
  },[playing,index,last]);
  useEffect(()=>{
    const chart=echarts.init(node.current,null,{renderer:'canvas',devicePixelRatio:Math.min(devicePixelRatio||1,2)});engine.current=chart;
    let frame;
    const observer=new ResizeObserver(()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>!chart.isDisposed()&&chart.resize());});
    observer.observe(node.current);
    return()=>{cancelAnimationFrame(frame);observer.disconnect();chart.dispose();engine.current=null;};
  },[]);
  useEffect(()=>{
    const chart=engine.current;
    const events=showEvents?markers:[];
    const entry=events.find(m=>m.kind==='entry'),exit=events.find(m=>m.kind==='exit');
    const hasVolume=showVolume&&candles.some(c=>finite(c.volume));
    const startView=viewport.current||home;
    const fillPoints=events.map(marker=>{
      const [time,price]=replayFillPoint(trade,marker,option,cfd);
      const buy=fillSide(trade.position,marker.kind)==='buy';
      const label=marker.kind==='entry'?'Entry':'Exit';
      const fill=fillPrice(marker.kind);
      return {kind:marker.kind,value:[time,price],barTime:marker.bar?.timestamp*1000,buy,color:buy?palette.green:palette.red,
        labelText:`${label} ${fill}${option||cfd?'':' premium'}`,
        description:`${label} · ${buy?'Buy':'Sell'} · ${clockTime(marker.time*1000,true)} ${zoneLabel} · ${fill} ${cfd?'CFD price':'option fill'}`};
    });
    const priceRange=(from,to)=>{
      const visible=candles.filter(c=>c.end*1000>=from&&c.timestamp*1000<=to);
      const fills=option||cfd?fillPoints.filter(p=>p.value[0]>=from&&p.value[0]<=to).map(p=>p.value[1]):[];
      const rows=visible.length||fills.length?visible:candles;
      const low=Math.min(...rows.map(c=>c.ohlc[2]),...fills),high=Math.max(...rows.map(c=>c.ohlc[3]),...fills);
      const pad=Math.max((high-low)*.13,high*.0003,option ? .0001 : 0);
      return {min:option?Math.max(0,low-pad):low-pad,max:high+pad};
    };
    const lines=showIndicators?overlays.map(([key,name,color])=>({type:'line',name,showSymbol:false,connectNulls:false,silent:true,z:3,lineStyle:{color,width:key==='vwap'?1.5:1,type:key.startsWith('pd')?'dotted':'solid'},encode:{x:0,y:1},data:candles.flatMap((c,i)=>[...(i&&candles[i-1].end!==c.timestamp||key==='vwap'&&i&&candles[i-1].start!==c.start?[[c.timestamp*1000,null]]:[]),[c.timestamp*1000,c.indicators[key]??null]])})):[];
    const segments=showIndicators?ribbonSegments(candles.map(c=>c.indicators.ema9),candles.map(c=>c.indicators.ema21)).filter(s=>candles[Math.floor(s.points[0][0])]?.end===candles[Math.ceil(s.points[1][0])]?.timestamp):[];
    const timestamp=index=>{const i=Math.floor(index),fraction=index-i;return (candles[i].timestamp+fraction*((candles[i+1]?.timestamp??candles[i].end)-candles[i].timestamp))*1000;};
    const ribbon={type:'custom',name:'EMA ribbon',silent:true,clip:true,z:1,data:segments.map((_,i)=>[i]),renderItem:(params,api)=>{const segment=segments[params.dataIndex];return {type:'polygon',shape:{points:segment.points.map(([index,price])=>api.coord([timestamp(index),price]))},style:{fill:segment.bull?'#27c98e20':'#bb304a20'}};}};
    const zones=showLevels?(levels?.instrument?.zones||[]).map(zone=>[{name:`${zone.type==='S'?'Supply':zone.type==='D'?'Demand':'Gap'} ${zone.low.toFixed(2)}–${zone.high.toFixed(2)}`,yAxis:zone.low,itemStyle:{color:zone.type==='S'?'#bb304a16':zone.type==='D'?'#087a4b16':'#f3c34d12'},label:{show:true,position:'insideTopRight',color:palette.muted,fontSize:10}},{yAxis:zone.high}]):[];
    const sessions=new Map();
    for(const candle of candles){
      if(!['pre','post'].includes(candle.sessionType))continue;
      const session=sessions.get(candle.start);
      if(session)session[1].xAxis=candle.end*1000;
      else sessions.set(candle.start,[{xAxis:candle.timestamp*1000,itemStyle:{color:'#7d669619'},label:{show:false}},{xAxis:candle.end*1000}]);
    }
    const timeAxis={type:'time',min:axis[0],max:axis[1],axisLine:{lineStyle:{color:palette.border}},axisLabel:{color:palette.muted,fontSize:10,hideOverlap:true,formatter:value=>displayDay(axis[0])===displayDay(axis[1])?clockTime(value):`${displayDay(value).slice(5,10)}\n${clockTime(value)}`},splitLine:{show:true,lineStyle:{color:palette.chartGrid}}};
    const timeOnly=fillPoints.filter(point=>point.value[1]===null);
    const frames=[{left:12,right:57,top:timeOnly.length?58:24,bottom:hasVolume?105:54},...(hasVolume?[{left:12,right:57,bottom:45,height:50}]:[])];
    const executionLayer={type:'custom',name:'Executions',z:10,encode:{x:0},data:fillPoints,
      tooltip:{trigger:'item',formatter:point=>point.data.description},
      renderItem:(params,api)=>{
        const point=fillPoints[params.dataIndex],grid=params.coordSys;
        const [time,price]=point.value;
        const [x,y]=api.coord([time,price??0]);
        if(x<grid.x-.5||x>grid.x+grid.width+.5)return;
        const {color,labelText,buy}=point,sign=buy?1:-1;
        const font='600 11px Inter, sans-serif',width=echarts.format.getTextRect(labelText,font).width+12;
        const children=[];
        let left=x-width/2,top;
        if(price===null){
          top=grid.y-(point.kind==='entry'?48:25);
          children.push({type:'line',shape:{x1:x,y1:top+19,x2:x,y2:grid.y},style:{stroke:color,lineDash:[3,3]}});
        }else{
          // The arrow tip touches the candle wick (underlying) or the saved premium (option).
          const points=[[0,0],[-6,8],[-2.5,8],[-2.5,15],[2.5,15],[2.5,8],[6,8]];
          children.push({type:'polygon',shape:{points:points.map(([dx,dy])=>[x+dx,y+sign*dy])},
            style:{fill:color,stroke:palette.panel,lineWidth:1.5,lineJoin:'round'}});
          top=buy?y+17:y-36;
          if(top>grid.y+grid.height-19||top<grid.y){
            left=x+width+10<=grid.x+grid.width?x+10:x-width-10;
            top=Math.max(grid.y,Math.min(grid.y+grid.height-19,y-9.5));
          }
        }
        left=Math.max(grid.x,Math.min(grid.x+grid.width-width,left));
        children.push({type:'rect',shape:{x:left,y:top,width,height:19,r:4},style:{fill:palette.panel,stroke:color,lineWidth:1}},
          {type:'text',style:{x:left+6,y:top+9.5,text:labelText,font,fill:color,verticalAlign:'middle'}});
        return {type:'group',children};
      }};
    const volumeLayer=hasVolume?[{type:'bar',name:volumeLabel,xAxisIndex:1,yAxisIndex:1,silent:true,barMaxWidth:12,
      data:candles.map(c=>({value:[c.timestamp*1000,c.volume],itemStyle:{color:c.ohlc[1]>=c.ohlc[0]?palette.green:palette.red,opacity:.45}}))}]:[];
    chart.setOption({animation:false,textStyle:{fontFamily:'Inter',color:palette.muted},grid:frames,
      tooltip:{backgroundColor:palette.panel,borderColor:palette.border,textStyle:{color:palette.text},trigger:'axis',renderMode:'richText',confine:true,axisPointer:{type:'cross',label:{formatter:p=>p.axisDimension==='x'?clockTime(p.value):p.axisIndex===1?compactVolume.format(p.value):money(p.value)}},formatter:rows=>{
        const row=rows.find(r=>r.seriesType==='candlestick');if(!row)return '';
        const [time,o,c,l,h]=row.data,bar=candles[row.dataIndex];
        const session=bar.sessionType==='pre'?' · Pre-market':bar.sessionType==='post'?' · After-hours':'';
        const volume=hasVolume&&finite(bar.volume)?`\n${volumeLabel} ${bar.volume.toLocaleString('en-US')}`:'';
        const format=option?optionPremium:money;
        const fills=fillPoints.filter(point=>(cfd?point.barTime:point.value[0])===time).map(point=>'\n'+point.description).join('');
        return `${trade.symbol} · ${journalStamp(time)} ${zoneLabel}${session}${bar.partial?' · Partial bar':''}\n${option?'Premium':'Underlying'} open ${format(o)} · close ${format(c)}\nLow ${format(l)} · high ${format(h)}${volume}${fills}`;
      }},
      xAxis:[{...timeAxis,axisLabel:{...timeAxis.axisLabel,show:!hasVolume}},...(hasVolume?[{...timeAxis,gridIndex:1}]:[])],
      yAxis:[{type:'value',position:'right',scale:true,...priceRange(...startView),axisLabel:{color:palette.muted,fontSize:10,formatter:value=>option?Number(value.toFixed(4)):value.toFixed(2)},splitLine:{lineStyle:{color:palette.border}}},
        ...(hasVolume?[{type:'value',gridIndex:1,position:'right',splitNumber:1,axisLabel:{color:palette.muted,fontSize:9,hideOverlap:true,formatter:value=>compactVolume.format(value)},splitLine:{show:false}}]:[])],
      dataZoom:[{type:'inside',xAxisIndex:hasVolume?[0,1]:[0],startValue:startView[0],endValue:startView[1],filterMode:'none',zoomOnMouseWheel:interact,moveOnMouseMove:interact,moveOnMouseWheel:false},{type:'slider',xAxisIndex:hasVolume?[0,1]:[0],bottom:5,height:15,startValue:startView[0],endValue:startView[1],filterMode:'none',showDetail:false,borderColor:palette.border,fillerColor:'#087a4b22',dataBackground:{lineStyle:{color:palette.chartAxis},areaStyle:{color:palette.border}},handleStyle:{color:palette.chartEstimate}}],
      series:[ribbon,...lines,{type:'candlestick',name:option?'Option premium':'Underlying price',z:5,encode:{x:0,y:[1,2,3,4]},data:candles.map(c=>[c.timestamp*1000,...c.ohlc]),barMaxWidth:12,itemStyle:{color:palette.green,color0:palette.red,borderColor:palette.green,borderColor0:palette.red},
        markLine:{silent:true,animation:false,label:{show:false},symbol:['none','none'],data:timeOnly.map(point=>({xAxis:point.value[0],lineStyle:{color:point.color,type:'dashed',width:1}}))},
        markArea:{silent:true,itemStyle:{color:'#8ab2bf0c'},data:[...sessions.values(),...zones,...(entry&&exit?[[{xAxis:entry.time*1000},{xAxis:exit.time*1000}]]:[])]}},executionLayer,...volumeLayer]},{notMerge:true});
    chart.on('datazoom',()=>{const state=chart.getOption().dataZoom[0],start=axis[0],span=axis[1]-start;const range=[start+span*state.start/100,start+span*state.end/100];viewport.current=range;chart.setOption({yAxis:[priceRange(...range)]});});
    chart.on('click',{seriesName:'Executions'},point=>focus(point.data.kind));
    return()=>{chart.off('datazoom');chart.off('click');};
  },[candles,markers,axis,home,trade,interact,showIndicators,showLevels,showEvents,showVolume,levels,clockTime,journalStamp,displayDay,zoneLabel,palette,overlays,option,cfd,volumeLabel]);
  const zoom=factor=>{const chart=engine.current;if(!chart)return;const state=chart.getOption().dataZoom[0],middle=(state.start+state.end)/2,half=Math.max(.25,Math.min(50,(state.end-state.start)*factor/2));chart.dispatchAction({type:'dataZoom',start:Math.max(0,middle-half),end:Math.min(100,middle+half)});};
  const lastInView=candles.findLast(c=>c.timestamp*1000<playback[1]&&c.end*1000>playback[0]);
  const missing=executions.filter(marker=>!marker.available);
  const firstBar=history[0].timestamp,lastBar=history.at(-1).end;
  const beforeHistory=missing.length>0&&missing.every(m=>m.time<firstBar);
  const afterHistory=missing.length>0&&missing.every(m=>m.time>=lastBar);
  const missingLabel=missing.length===2?'Entry and exit':missing[0]?.kind==='entry'?'Entry':'Exit';
  return <div className="journal-trade-canvas-wrap">
    <div className="review-chart-toolbar">
      <div className="review-event-actions" role="group" aria-label="Find an execution">
        {executions.map(marker=>{const entry=marker.kind==='entry',label=entry?'Entry':'Exit';
          const side=fillSide(trade.position,marker.kind),Icon=side==='buy'?ArrowUp:ArrowDown;
          const canFocus=option||cfd||marker.available||history.some(c=>c.end>marker.time-focusPadding/1000&&c.timestamp<marker.time+focusPadding/1000);
          return <button key={marker.kind} type="button" className={'review-chart-event '+side} disabled={!canFocus}
          aria-label={'Focus '+marker.kind} title={canFocus?`Focus saved ${marker.kind} time`:'No underlying candles near this fill'} onClick={()=>focus(marker.kind)}>
          <span><Icon size={13} weight="bold" aria-hidden="true"/>{label}</span><time dateTime={new Date(marker.time*1000).toISOString()}>{clockTime(marker.time*1000,true)}</time><b>{fillPrice(marker.kind)}{!option&&!cfd&&' premium'}</b>
        </button>;})}
      </div>
      <div className="review-chart-zoom" role="group" aria-label="Replay chart zoom">
        <button type="button" className="icon-button" title="Zoom in" aria-label="Zoom trade chart in" onClick={()=>zoom(.65)}><Plus size={16}/></button>
        <button type="button" className="icon-button" title="Zoom out" aria-label="Zoom trade chart out" onClick={()=>zoom(1.5)}><Minus size={16}/></button>
        <button type="button" className="text-button" onClick={()=>{setPlaying(false);setCursor(null);viewport.current=home;engine.current?.dispatchAction({type:'dataZoom',startValue:home[0],endValue:home[1]});}}><ArrowsOutSimple size={16}/>Fit trade</button>
      </div>
    </div>
    {missing.length>0&&<p className="journal-chart-warning" role="status">
      {beforeHistory?`${missingLabel} ${missing.length===1?'falls':'fall'} before the first ${provider} candle at ${journalStamp(firstBar*1000)} ${zoneLabel}.`:
        afterHistory?`${missingLabel} ${missing.length===1?'falls':'fall'} outside candle coverage. The last ${provider} candle ends at ${journalStamp(lastBar*1000)} ${zoneLabel}.`:
        `${missingLabel} ${missing.length===1?'time has':'times have'} no covering source candle.`}
      {' '}{journal==='ibkr'&&<a href="#settings/connections">Check the IBKR report timezone</a>}
    </p>}
    {showIndicators&&lastInView&&<div className="review-readings" aria-label="Indicator readings at the last replay candle">
      <span>{clockTime(lastInView.timestamp*1000)} {zoneLabel}</span>
      {overlays.slice(0,3).map(([key,name,color])=><span key={key}><i style={{background:color}}/>{name} <b>{finite(lastInView.indicators[key])?lastInView.indicators[key].toFixed(2):'—'}</b></span>)}
    </div>}
    <div className="journal-trade-canvas" data-interact={interact} ref={node} role="img" aria-label={`${trade.symbol} ${timeframe} ${option?'option premium':cfd?'stock':'underlying'} candlesticks. ${showEvents?markers.map(m=>`${m.kind} at ${journalStamp(m.time*1000)} ${zoneLabel}${m.available?' marked':' has no covering candle'} · saved ${cfd?'CFD price':'option fill'} ${fillPrice(m.kind)}`).join('. '):'Execution markers hidden.'}${showVolume&&candles.some(c=>finite(c.volume))?` ${option?'Option contract volume':'Underlying share volume'}.`:''}`} style={{touchAction:interact?'none':'pan-y'}}/>
    {steps.length>0&&<div className="review-player" role="group" aria-label={option?'Option candle playback':'Underlying candle playback'}>
      <div className="review-play-buttons">
        <button aria-label="First candle" disabled={index===0} onClick={()=>seek(0)}><SkipBack/></button>
        <button aria-label="Previous candle" disabled={index===0} onClick={()=>seek(index-1)}><CaretLeft/></button>
        <button className="play" aria-label={playing?'Pause replay':'Play replay'} disabled={last<1} onClick={togglePlay}>{playing?<Pause weight="fill"/>:<Play weight="fill"/>}</button>
        <button aria-label="Next candle" disabled={index>=last} onClick={()=>seek(index+1)}><CaretRight/></button>
        <button aria-label="Last candle" disabled={index>=last} onClick={()=>seek(last)}><SkipForward/></button>
        <output>{clockTime(steps[index].end*1000,true)} / {clockTime(steps[last].end*1000,true)} {zoneLabel}</output>
      </div>
      <input type="range" aria-label="Replay candle" aria-valuetext={journalStamp(steps[index].end*1000)} min={0} max={last} value={index} disabled={last<1} onChange={e=>seek(Number(e.target.value))}/>
    </div>}
    {!steps.length&&!(cfd&&timeframe==='D')&&<p className="journal-help">No completed candles for playback in this trade window.</p>}
    <details className="review-chart-settings"><summary>{option||cfd?'Chart controls':'Chart controls & indicators'}</summary><div className="journal-chart-overlays">{!option&&!cfd&&<><label><input type="checkbox" checked={showIndicators} onChange={e=>setShowIndicators(e.target.checked)}/>Indicators</label><label><input type="checkbox" checked={showLevels} onChange={e=>setShowLevels(e.target.checked)}/>Saved zones</label></>}<label><input type="checkbox" checked={showEvents} onChange={e=>setShowEvents(e.target.checked)}/>Execution markers</label><label><input type="checkbox" checked={showVolume} onChange={e=>setShowVolume(e.target.checked)}/>{volumeLabel}</label>{!option&&!cfd&&<span>{levels?.instrument?`${levels.instrument.sourceDate} · ${levels.instrument.timeframe} source`:'No matching dated zones'}</span>}</div>
    <div className="journal-trade-chart-tools"><button type="button" className="text-button" aria-pressed={interact} onClick={()=>setInteract(v=>!v)}><Hand size={16}/>{interact?'Done interacting':'Interact'}</button></div>
    {showIndicators&&<div className="journal-indicator-legend">{overlays.map(([id,label,color])=><span key={id}><i style={{background:color}}/>{label}{!candles.some(c=>finite(c.indicators[id]))?' · unavailable':''}</span>)}</div>}
  </details></div>;
}
