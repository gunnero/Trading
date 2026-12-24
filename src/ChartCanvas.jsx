import {chartCommand,chartKeyStorage} from './data/chart-shortcuts.mjs';
import {readView} from './useDeskView';
import {chartEvents,mergeMarkers} from './data/chart-events.mjs';
import {VolumeProfile} from './VolumeProfile';
import {anchoredVwap,barSeconds} from './data/anchored-vwap.mjs';
import {tradingDay} from './data/market-session.mjs';
import {validDay} from './data/calendar.mjs';
import {isEquityKey} from './data/instruments.mjs';
import {chartNotes} from './data/chart-notes.mjs';
import {ChartTemplates} from './ChartTemplates';
import {watchChartSurface} from './chart-surface';
import {useChartPalette} from './appearance';
import {useDisplayTime} from './DisplayTime';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { LineChart, CandlestickChart, BarChart, CustomChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, DataZoomComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { formatPrice, zoneName, zoneText } from './data/market';

import {ribbonSegments} from './data/indicators.mjs';
import {INDICATORS,IndicatorControls,validIndicator} from './ChartIndicators';
import {ChartNavigation,useChartNavigation} from './ChartNavigation';
import {usePriceScale} from './PriceScale';
import {TouchChart} from './TouchChart';
import {DrawingChart} from './ChartDrawings';
import {useSavedChart} from './ChartSettings';
import {chartLimitOrders,limitOrderLabel,limitOrderDescription,layoutLimitOrders} from './data/chart-limit-orders.mjs';

echarts.use([LineChart, CandlestickChart, BarChart, CustomChart, GridComponent, TooltipComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, DataZoomComponent, CanvasRenderer]);
// Ignore reserved browser zoom/history combinations even when a chart
// has focus. The fallback handles only unmodified or Shift chart controls.
function handleChartKey(input,settings,priceScale,navigation){
  if(input.defaultPrevented||input.nativeEvent?.isComposing||input.metaKey||input.ctrlKey||input.altKey)return;
  const event=chartCommand(input,readView(chartKeyStorage))||input;
  if(event.key==='Home'||event.key==='0'){event.preventDefault();settings.reset();}
  else if(!priceScale.onKeyDown(event))navigation.onKeyDown(event);
}

function useChart(option,onZoom) {
  const ref = useRef(null),instance=useRef(null),zoomCallback=useRef(onZoom),[ready,setReady]=useState(null);zoomCallback.current=onZoom;
  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, null, { renderer: 'canvas', devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2) });
    instance.current=chart;setReady(chart);
    chart.on('datazoom',()=>{const zoom=chart.getOption().dataZoom?.[0];if(zoom)zoomCallback.current?.({start:zoom.start,end:zoom.end});});
    const release=watchChartSurface(ref.current,chart);
    return ()=>{release();instance.current=null;};
  }, []);
  useEffect(()=>{instance.current?.setOption(option,{replaceMerge:['series']});if(option.tooltip?.showContent===false)instance.current?.dispatchAction({type:'hideTip'});},[option]);
  return {ref,chart:ready};
}
export function PriceChart({ events, setup, observedAt, onCandle, opening=[], walls=[], symbol, drawingKey=symbol, instrument, timeframe, candles, price, percent = false, indicators, referenceLine, orderLines=[], source='Yahoo Finance' }) {
  const [showNotes,toggleNotes]=useState(true);
  const technical=useMemo(()=>observedAt?chartNotes(candles,timeframe,drawingKey,source,setup,observedAt):[],
    [candles,timeframe,drawingKey,source,setup,observedAt]);
  const [showEvents,setShowEvents]=useState(false);
  const contextual=useMemo(()=>events?chartEvents(candles,timeframe,symbol,events):[],
    [candles,timeframe,symbol,events?.briefing.now,events?.briefing.calendar,events?.briefing.earnings,
      events?.briefing.news,events?.entry,events?.journal,events?.broker,events?.prints,events?.listing]);
  const notes=showEvents?mergeMarkers(technical,contextual):technical;
  const [compact,setCompact]=useState(()=>window.matchMedia('(max-width: 540px)').matches);
  useEffect(()=>{
    const mobile=window.matchMedia('(max-width: 540px)');
    const resize=()=>setCompact(mobile.matches);
    mobile.addEventListener('change',resize);
    return ()=>mobile.removeEventListener('change',resize);
  },[]);
  const palette = useChartPalette();
  const {clockStamp,zoneLabel}=useDisplayTime();
  const scope=`${drawingKey}|${timeframe}`,settings=useSavedChart(scope),{config}=settings;
  const {enabled,fitIndicators,fitLevels}=config;
  const setEnabled=change=>settings.set(current=>({...current,enabled:typeof change==='function'?change(current.enabled):change}));
  const setFitIndicators=fitIndicators=>settings.set({fitIndicators,priceRange:null});
  const [anchor,chooseAnchor]=useState(null);
  const canAnchor=isEquityKey(drawingKey)&&!!barSeconds[timeframe];
  const anchorTime=canAnchor&&anchor?.scope===scope?anchor.time:null;
  const anchored=useMemo(()=>anchorTime?anchoredVwap(candles,timeframe,anchorTime):null,[candles,timeframe,anchorTime]);
  const plotted=INDICATORS.filter(item=>enabled[item.key]).flatMap(item=>item.series.filter(key=>indicators?.series?.[key]?.some(validIndicator)).map(key=>({...item,color:item.key==='vwap'?palette.chartVwap:item.key==='ema'?palette.chartEma:item.color,id:key,values:indicators.series[key],name:key==='ema9'?'9 EMA':key==='ema21'?'21 EMA':item.label})));
  if(anchored)plotted.push({id:'anchored',name:'Anchored VWAP',color:palette.amber,values:anchored});
  const formatValue=value=>percent?`${value.toFixed(3)}%`:formatPrice(value);
  // Reuse formatted timestamps when the live price or display controls change.
  const {data,labels}=useMemo(()=>{
    const daily=['D','W','M'].includes(timeframe);
    const data=candles.map(row=>{
      if(daily)return {...row,label:row.date.slice(0,timeframe==='M'?7:10),time:row.date};
      const stamp=clockStamp(row.timestamp*1000);
      return {...row,label:stamp.replace(' · ','\n'),time:stamp+' '+zoneLabel};
    });
    const labels=data.map(row=>row.label).concat(Array(Math.ceil(data.length*.25)).fill(''));
    return {data,labels};
  },[candles,timeframe,clockStamp,zoneLabel]);
  const sessionStart=useMemo(()=>canAnchor&&validDay(data.at(-1)?.date)?Date.parse(tradingDay(data.at(-1).date).open)/1000:null,[canAnchor,data]);
  const navigation=useChartNavigation(`${symbol}:${timeframe}`,labels.length,[0,1],(data.length-1)/(labels.length-1)*100,{view:config.timeRange,onChange:timeRange=>settings.set({timeRange})});
  const first=Math.min(data.length-1,Math.floor(navigation.view.start/100*(labels.length-1))),last=Math.min(data.length,Math.ceil(navigation.view.end/100*(labels.length-1))+1),visibleData=data.slice(first,last);
  const fittedZones=config.showLevels&&fitLevels&&instrument?instrument.zones:[];
  const indicatorValues=fitIndicators?plotted.flatMap(item=>item.values.slice(first,last).filter(validIndicator)):[];
  const referenceValues=Number.isFinite(referenceLine?.value)?[referenceLine.value]:[];
  const orderReferences=chartLimitOrders(orderLines,palette),orderValues=orderReferences.map(line=>line.value);
  const quoteValues=last===data.length&&Number.isFinite(price)?[price]:[];
  if(last===data.length||fitLevels)quoteValues.push(...walls.map(w=>w.strike));
  const low = Math.min(...quoteValues,...referenceValues,...orderValues,...visibleData.map(row=>row.ohlc[2]),...fittedZones.map(z=>z.low),...indicatorValues), high = Math.max(...quoteValues,...referenceValues,...orderValues,...visibleData.map(row=>row.ohlc[3]),...fittedZones.map(z=>z.high),...indicatorValues);
  const padding = Math.max(percent ? 0.005 : Math.max(.02,Math.abs(high)*.0004), (high-low)*.12);
  const scale=percent?1000:100;
  const priceScale=usePriceScale(scope,{min:Math.floor((low-padding)*scale)/scale,max:Math.ceil((high+padding)*scale)/scale},{persist:{range:config.priceRange,onChange:priceRange=>settings.set({priceRange})}});
  const {min,max}=priceScale.range;
  const tickInterval = Math.max(1, Math.ceil((labels.length*(navigation.view.end-navigation.view.start)/100)/6)-1);
  const rangeLines=opening.flatMap(range=>{
    const start=data.findIndex(row=>row.timestamp>=range.start&&row.timestamp<range.end);
    if(start<0)return [];
    const color=range.minutes===5?palette.primary:range.minutes===15?palette.amber:palette.green;
    return [range.high,range.low].map(value=>[
      {coord:[start,value],lineStyle:{color,width:1.5,type:'dashed'},label:{show:false}},
      {coord:[labels.length-1,value],label:{show:false}}
    ]);
  });
  const wallLines=walls.filter(w=>w.strike>=min&&w.strike<=max).map(w=>{
    const call=w.side==='call',color=call?palette.red:palette.green;
    const name=(call?'Call wall ':'Put wall ')+formatValue(w.strike);
    const above=walls.every(other=>other.strike<w.strike||(other.strike===w.strike&&(call||other.side===w.side)));
    return {name,yAxis:w.strike,lineStyle:{color,type:'dashed',width:1.5},
      label:{show:true,position:above?'insideStartTop':'insideStartBottom',formatter:name,
        color,backgroundColor:palette.panel,fontSize:11,padding:[3,5]}};
  });
  const visibleZones = config.showLevels?(instrument?.zones.filter(z => z.low <= max && z.high >= min) || []):[];
  // Dense daily zones can overlap when a real history spans a wider price range.
  const labelCenters=[],labeledZones=new Set(),labelGap=(max-min)*.065;
  const zoneReference=Number.isFinite(price)?price:visibleData.at(-1)?.ohlc[1];
  for(const zone of [...visibleZones].sort((a,b)=>Math.abs((a.low+a.high)/2-zoneReference)-Math.abs((b.low+b.high)/2-zoneReference))){
    if(zone.high>min+labelGap&&labelCenters.every(center=>Math.abs(zone.high-center)>labelGap)){labeledZones.add(zone);labelCenters.push(zone.high);}
  }
  const ribbon=enabled.ema?ribbonSegments(indicators?.series?.ema9||[],indicators?.series?.ema21||[]):[];
  const overlaySeries=plotted.map(item=>({
    type:'line',id:item.id,name:item.name,data:item.values,showSymbol:!!item.cross,showAllSymbol:!!item.cross,
    symbol:item.cross?'path://M-3,-.5L-.5,-.5L-.5,-3L.5,-3L.5,-.5L3,-.5L3,.5L.5,.5L.5,3L-.5,3L-.5,.5L-3,.5Z':'none',symbolSize:6,
    connectNulls:false,lineStyle:{color:item.color,width:item.cross?0:item.id==='vwap'?2:1.5,type:item.id==='ema21'?'dashed':'solid'},itemStyle:{color:item.color},z:4,
  }));
  // Break VWAP at session boundaries without discarding the first value in each session.
  const vwapIndex=overlaySeries.findIndex(item=>item.id==='vwap');
  if(vwapIndex>=0){
    const original=overlaySeries.splice(vwapIndex,1)[0],groups=new Map();
    original.data.forEach((value,index)=>{const session=indicators.sessions[index];if(!groups.has(session))groups.set(session,Array(data.length).fill(null));groups.get(session)[index]=value;});
    for(const [session,values] of groups)overlaySeries.push({...original,id:`vwap-${session}`,data:values,showSymbol:values.filter(validIndicator).length===1,symbol:'circle',symbolSize:3});
  }
  const option = {
    animation: false,
    textStyle: { fontFamily: 'Inter, sans-serif', color: palette.muted },
    grid: [{ left: 10, right: 68, top: 5, bottom: 68 }, { left: 10, right: 68, bottom: 68, height: 40 }],
    dataZoom:navigation.dataZoom,
    tooltip: { showContent:config.panel==='indicators'&&config.hoverValues, className:'chart-hover-details', trigger: 'axis', confine:true, backgroundColor: palette.panel, borderColor: palette.border, textStyle: { color: palette.text, fontSize: 12 }, axisPointer: { type: 'cross', label: { color: palette.text, backgroundColor: palette.selection } }, formatter: params => {
      const candle = params.find(p => p.seriesType === 'candlestick');
      if (!candle) return '';
      const row = data[candle.dataIndex];
      if (!row) return '';
      const indicatorText=plotted.filter(item=>validIndicator(item.values[candle.dataIndex])).map(item=>`<br/><span style="color:${item.color}">●</span> ${item.name}: ${formatValue(item.values[candle.dataIndex])}`).join('');
      return `${symbol} · ${row.time} · ${source}${row.partial ? ' · Partial bar' : ''}<br/>Open ${formatValue(row.ohlc[0])} &nbsp; Close ${formatValue(row.ohlc[1])}<br/>Low ${formatValue(row.ohlc[2])} &nbsp; High ${formatValue(row.ohlc[3])}${indicatorText}`;
    } },
    xAxis: [
      { type: 'category', data: labels, boundaryGap: true, axisLine: { lineStyle: { color: palette.border } }, axisTick: { show: false }, axisLabel: { show: false }, splitLine: { show: true, interval: tickInterval, lineStyle: { color: palette.chartGrid, width: 1 } } },
      { gridIndex: 1, type: 'category', data: labels, boundaryGap: true, axisLine: { lineStyle: { color: palette.border } }, axisTick: { show: false }, axisLabel: { color: palette.muted, fontSize: compact?10:11, lineHeight: 14, interval: tickInterval, hideOverlap: true } },
    ],
    yAxis: [
      { min, max, splitNumber: 6, type: 'value', position: 'right', axisLabel: { color: palette.text, fontSize: compact?11:12, hideOverlap:true, formatter: n => Number.isFinite(price)&&Math.abs(n-price)<(max-min)*.044?'':percent?`${n.toFixed(3)}%`:n.toFixed(2) }, splitLine: { lineStyle: { color: palette.border } }, axisLine: { show: true, lineStyle: { color: palette.chartAxis } } },
      { gridIndex: 1, type: 'value', show: false },
    ],
    series: [
      { type: 'candlestick', id:'price',name: `${source} candles`, data: data.map(x => x.ohlc), barWidth:'66%', barMaxWidth: 20, itemStyle: { color: palette.green, color0: palette.red, borderColor: palette.green, borderColor0: palette.red, borderWidth:1 },
        markPoint:{silent:true,symbol:'circle',symbolSize:17,symbolOffset:[0,-12],
          label:{show:true,fontSize:10,fontWeight:700,color:palette.onPrimary,formatter:p=>p.name},
          data:showNotes?notes.map(({index,label})=>({name:label,coord:[index,candles[index].ohlc[3]],
            itemStyle:{color:label==='X'?palette.red:label==='V'?palette.amber:palette.primary}})):[]},
        markArea: { silent: true, data: visibleZones.filter(z => z.low !== z.high).map(z => [
          { name: compact?z.type:`${zoneName(z.type)}  ${zoneText(z)}`, yAxis: z.low, itemStyle: { color: z.type === 'S' ? '#ef747324' : z.type === 'D' ? '#29c5b029' : '#8f590024', borderColor: z.type === 'S' ? '#ad5c5966' : z.type === 'D' ? '#288b8066' : '#8f590066', borderWidth: 1 }, label: { show: labeledZones.has(z), position: 'insideTopRight', color: palette.text, fontSize: 12, padding: [7, 8] } }, { yAxis: z.high }
        ]) },
        markLine: { silent: true, symbol: ['none', 'none'], lineStyle: { color: palette.primary, type: 'dotted', width: 1 }, label: { position: 'end', formatter: Number.isFinite(price)?formatValue(price):'', color: palette.onPrimary, fontWeight: 700, backgroundColor: palette.primary, padding: [5, 5], borderRadius: 3, fontSize: 11 }, data: [...rangeLines,...wallLines,...(Number.isFinite(price)?[{yAxis:price}]:[]),...referenceValues.map(value=>({name:'Account average paid',yAxis:value,lineStyle:{color:palette.primary,type:'dashed',width:2},label:{show:true,position:'insideStartTop',formatter:`${referenceLine.label} ${formatValue(value)} ${referenceLine.currency}`,color:palette.primary,backgroundColor:palette.selection,fontWeight:500,padding:[4,6]}})),...visibleZones.filter(z=>z.low===z.high).map(z=>({yAxis:z.low,lineStyle:{color:z.type==='S'?palette.red:z.type==='D'?palette.green:palette.amber,type:'solid'},label:{show:labeledZones.has(z),position:'insideEndTop',formatter:compact?z.type:`${zoneName(z.type)}  ${formatValue(z.low)}`,color:palette.text,backgroundColor:'transparent',fontWeight:400}}))] }
      },
      { type: 'bar', id:'volume',xAxisIndex: 1, yAxisIndex: 1, data: data.map(x => ({ value: x.volume, itemStyle: { color: x.ohlc[1] >= x.ohlc[0] ? palette.chartVolumeUp : palette.chartVolumeDown } })), silent: true, barMaxWidth: 18 },
      {type:'custom',id:'ema-ribbon',name:'9 / 21 EMA ribbon',silent:true,clip:true,z:1,data:ribbon.map((_,i)=>[i,0]),renderItem:(params,api)=>{
        const segment=ribbon[params.dataIndex];
        return {type:'polygon',shape:{points:segment.points.map(([x,y])=>{const point=api.coord([Math.floor(x),y]);return [point[0]+(x-Math.floor(x))*api.size([1,0])[0],point[1]];})},style:{fill:segment.bull?'#08998138':'#f2364538'}};
      }},
      ...overlaySeries,
      {type:'custom',id:'limit-orders',name:'Pending limit orders',silent:true,clip:true,z:7,tooltip:{show:false},data:orderReferences.length?[0]:[],renderItem:params=>{
        const grid=params.coordSys,bottom=grid.y+grid.height;
        const reserved=referenceValues.filter(value=>value>=min&&value<=max).map(value=>{const y=bottom-(value-min)/(max-min)*grid.height;return {top:y-28,bottom:y+4};});
        const layout=layoutLimitOrders(orderReferences,{min,max,top:grid.y,bottom,reserved});
        return {type:'group',children:layout.flatMap(line=>[
          {type:'line',shape:{x1:grid.x,y1:line.y,x2:grid.x+grid.width,y2:line.y},style:{stroke:line.color,lineWidth:1.5,lineDash:[6,6],lineDashOffset:line.side==='SELL'?6:0,opacity:line.stale ? .65 : 1}},
          ...(line.labelY===null?[]:[
            ...(Math.abs(line.y-line.labelY)>4?[{type:'line',shape:{x1:grid.x+4,y1:line.y,x2:grid.x+4,y2:line.labelY},style:{stroke:line.color,lineWidth:1,opacity:.7}}]:[]),
            {type:'text',style:{text:limitOrderLabel(line),x:grid.x+8,y:line.labelY,verticalAlign:'middle',font:'500 10px Inter, sans-serif',lineHeight:13,width:Math.max(0,Math.min(260,grid.width-28)),overflow:'truncate',fill:line.color,backgroundColor:palette.panel,padding:[3,5],borderRadius:3}},
          ]),
        ])};
      }},
    ]
  };
  const {ref,chart:instance} = useChart(option,navigation.setView);
  useEffect(()=>{
    if(!instance||!onCandle)return;
    const renderer=instance.getZr();
    const point=event=>{
      if(!instance.containPixel({gridIndex:0},[event.offsetX,event.offsetY]))return;
      const index=Math.round(instance.convertFromPixel({xAxisIndex:0},event.offsetX));
      onCandle(candles[index]?.timestamp??null);
    };
    renderer.on('mousemove',point);
    renderer.on('click',point);
    return ()=>{renderer.off('mousemove',point);renderer.off('click',point);};
  },[instance,onCandle,candles]);
  return <>
    {canAnchor&&config.panel==='indicators'&&<VolumeProfile data={data} visible={visibleData} sessionStart={sessionStart}/>}
    {canAnchor&&config.panel==='indicators'&&<div className="chart-settings-panel">
      <label className="linked-controls">Anchored VWAP
        <select aria-label="VWAP anchor" style={{maxWidth:'100%'}} value={anchorTime||''}
          onChange={event=>chooseAnchor(event.target.value?{scope,time:Number(event.target.value)}:null)}>
          <option value="">Off</option>
          {anchorTime&&!data.some(row=>row.timestamp===anchorTime)&&<option value={anchorTime}>Outside loaded history</option>}
          {data.map((row,index)=>{
            const note=notes.find(n=>n.index===index);
            return <option key={row.timestamp} value={row.timestamp}>
              {row.timestamp===sessionStart?'Latest session open · ':''}{note?note.description+' · ':''}{row.time}
            </option>;
          })}
        </select>
      </label>
      <small>{anchorTime?(anchored?'Anchored VWAP '+formatValue(anchored.at(-1))+' · Includes the latest available volume.':'Incomplete prices, volume or history for this anchor.'):
        'Choose a candle, chart marker or loaded session open. Uses volume-weighted typical prices across regular sessions.'}</small>
    </div>}
    {(!!technical.length||!!contextual.length)&&<details className="cross-market">
      <summary>Chart markers · {showNotes?'B break · R retest · X invalidating quote · V volume':'Hidden'}</summary>
      <label><input type="checkbox" checked={showNotes} onChange={e=>toggleNotes(e.target.checked)}/> Show chart markers</label>
      {!!contextual.length&&<><label><input type="checkbox" checked={showEvents} disabled={!showNotes} onChange={e=>setShowEvents(e.target.checked)}/>
        Show {contextual.length} matching events</label>
        <p>P reported print · C schedule · N market headline · E earnings date (daily) · T journal entry or exit · + multiple markers.
          Only loaded feeds and journal records are included. IBKR records appear after opening its journal. Dates match the New York session.</p></>}
      <p>Break and retest markers require matching chart and scan sources, intervals and closing prices. Times identify candle starts. X marks a quote within that candle. Volume uses the prior ten completed candles in the same session.</p>
      {notes.map(note=><div key={note.index}>{data[note.index].time} · {note.description}</div>)}
    </details>}
    {referenceValues.length>0&&(referenceLine.value<min||referenceLine.value>max)&&<p className="pm-chart-range-note">Average paid is outside your saved price range. <button className="text-button" onClick={()=>settings.set({priceRange:null})}>Fit average price</button></p>}{orderValues.some(value=>value<min||value>max)&&<p className="pm-chart-range-note">Some limit orders are outside your saved price range. <button className="text-button" onClick={()=>settings.set({priceRange:null})}>Fit limit orders</button></p>}{config.panel==='indicators'&&<><ChartTemplates config={config} apply={settings.set}/><IndicatorControls indicators={indicators} enabled={enabled} setEnabled={setEnabled} fit={fitIndicators} setFit={setFitIndicators} formatValue={formatValue}/></>} {config.panel==='navigation'&&<ChartNavigation navigation={navigation} count={visibleData.length} priceScale={priceScale} onReset={settings.reset} compact/>}<TouchChart scope={scope} instance={instance} rows={data} format={formatValue} panel={config.panel}><DrawingChart scope={`${drawingKey}|${timeframe}`} symbol={symbol} timeframe={timeframe} times={data.map(row=>row.timestamp)} instance={instance} formatValue={formatValue}><div ref={ref} className="price-chart" role="img" tabIndex={0} {...priceScale.handlers} {...priceScale.attributes} onKeyDown={input=>handleChartKey(input,settings,priceScale,navigation)} data-view-start={navigation.view.start.toFixed(2)} data-view-end={navigation.view.end.toFixed(2)} data-opening-lines={rangeLines.length} data-wall-count={wallLines.length} data-limit-order-count={orderReferences.length} data-visible-limit-order-count={orderValues.filter(value=>value>=min&&value<=max).length} aria-label={`${symbol} ${source} ${timeframe} candlestick chart. ${data.length} actual candles.${wallLines.length?' '+wallLines.map(l=>l.name).join(', ')+'.':''}${Number.isFinite(price)?` Latest price ${price}${percent?' percent':''}.`:''}${referenceValues.length?` Average paid reference ${referenceLine.value} ${referenceLine.currency}.`:''}${orderReferences.length?` Limit orders: ${orderReferences.map(limitOrderDescription).join('; ')}. Read-only price references; crowded labels are detailed in the order list.`:''}${instrument?` ${visibleZones.length} of ${instrument.zones.length} imported reference levels in view.`:''} Indicators: ${plotted.map(item=>item.name).join(', ')||'unavailable or hidden'}. Drag the price axis to scale; double-click it to restore auto. Use plus/minus to zoom time, Shift plus/minus to scale price, arrows to pan, Home to reset.`} /></DrawingChart></TouchChart>
    {compact&&visibleZones.length>0&&<details className="compact-zones"><summary>Visible zones · {visibleZones.length}</summary>
      {visibleZones.map(z=><div key={z.type+':'+z.low+':'+z.high}>{z.type} · {zoneName(z.type)} {zoneText(z)}</div>)}
    </details>}</>;
}

const treasuryDay=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const treasuryMonth=new Intl.DateTimeFormat('en-US',{month:'short',year:'2-digit',timeZone:'UTC'});

export function TreasuryHistoryChart({points}) {
  const palette = useChartPalette();
  const settings=useSavedChart('US2Y|D'),{config}=settings;
  const navigation=useChartNavigation('US2Y',points.length,[0],100,{view:config.timeRange,onChange:timeRange=>settings.set({timeRange})}),first=Math.floor(navigation.view.start/100*(points.length-1)),last=Math.ceil(navigation.view.end/100*(points.length-1))+1;
  const values=points.map(point=>point.price),visible=values.slice(first,last),low=Math.min(...visible),high=Math.max(...visible),padding=Math.max(.02,(high-low)*.12);
  const dateAxis=visible.length>90?treasuryMonth:treasuryDay;
  const priceScale=usePriceScale('US2Y',{min:Math.floor((low-padding)*100)/100,max:Math.ceil((high+padding)*100)/100},{top:18,bottom:62,persist:{range:config.priceRange,onChange:priceRange=>settings.set({priceRange})}});
  const {ref,chart:instance}=useChart({
    animation:false,textStyle:{fontFamily:'Inter, sans-serif',color:palette.muted},grid:{left:12,right:68,top:18,bottom:62},dataZoom:navigation.dataZoom,
    tooltip:{showContent:config.panel==='indicators'&&config.hoverValues,className:'chart-hover-details',trigger:'axis',backgroundColor:palette.panel,borderColor:palette.border,textStyle:{color:palette.text,fontSize:12},formatter:params=>{const point=points[params[0]?.dataIndex];return point?`${point.date} · U.S. Treasury<br/>2-year par yield: ${point.price.toFixed(2)}%`:'';}},
    xAxis:{type:'category',data:points.map(point=>point.date),boundaryGap:false,axisLine:{lineStyle:{color:palette.border}},axisTick:{show:false},axisLabel:{color:palette.muted,fontSize:10,hideOverlap:true,formatter:day=>dateAxis.format(new Date(day))}},
    yAxis:{type:'value',position:'right',...priceScale.range,minInterval:.01,axisLabel:{color:palette.muted,fontSize:11,formatter:n=>`${n.toFixed(2)}%`},splitLine:{lineStyle:{color:palette.border}}},
    series:[{type:'line',data:values,symbol:'circle',showSymbol:visible.length<=30,symbolSize:6,connectNulls:false,lineStyle:{color:palette.primary,width:2},itemStyle:{color:palette.primary},areaStyle:{color:palette.primary,opacity:.08}}],
  },navigation.setView);
  return <>{config.panel==='indicators'&&<div className="chart-settings-panel">Treasury daily observations · hover the plot to inspect a published yield. Candlestick indicators are not applied.</div>}{config.panel==='navigation'&&<ChartNavigation navigation={navigation} count={visible.length} label="observations" priceScale={priceScale} onReset={settings.reset} compact/>}<TouchChart scope="US2Y|D" instance={instance} rows={points} panel={config.panel}><DrawingChart scope="US2Y|D" symbol="US 2Y" timeframe="D" times={points.map(point=>Date.parse(point.date)/1000)} instance={instance} formatValue={value=>`${value.toFixed(2)}%`} top={18} bottom={62}><div ref={ref} className="price-chart" role="img" tabIndex={0} {...priceScale.handlers} {...priceScale.attributes} onKeyDown={input=>handleChartKey(input,settings,priceScale,navigation)} data-view-start={navigation.view.start.toFixed(2)} data-view-end={navigation.view.end.toFixed(2)} aria-label={`US 2Y U.S. Treasury daily yield chart. ${points.length} published observations from ${points[0].date} to ${points.at(-1).date}. Last yield ${points.at(-1).price} percent. Drag the price axis to scale; double-click it to restore auto. Use plus/minus to zoom time, Shift plus/minus to scale price, arrows to pan, Home to reset.`}/></DrawingChart></TouchChart></>;
}

// Read-only overview: independent of full-chart saved axes, panels and drawings.
export function GridChart({symbol,timeframe,candles,indicators,instrument,provider,fitLevels=false,focusZone,anchorTimes=[],eventMarker,onZoneSelect}){
  const palette = useChartPalette();
  const {clockStamp,zoneLabel}=useDisplayTime();
  const labels=useMemo(()=>{
    if(candles[0].date===candles.at(-1).date)return candles.map(row=>clockStamp(row.timestamp*1000).split(' · ').at(-1));
    const dates=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',month:'short',
      ...(['W','M'].includes(timeframe)?{year:'2-digit'}:{day:'numeric',
        ...(candles[0].date.slice(0,4)!==candles.at(-1).date.slice(0,4)?{year:'2-digit'}:{})})});
    return candles.map(row=>dates.format(new Date(row.date+'T12:00:00Z')));
  },[candles,timeframe,clockStamp]);
  const lastClose=candles.at(-1).ohlc[1];
  const fitted=fitLevels?instrument?.zones || []:[];
  const low=Math.min(...candles.map(row=>row.ohlc[2]),...fitted.map(zone=>zone.low)),high=Math.max(...candles.map(row=>row.ohlc[3]),...fitted.map(zone=>zone.high));
  const padding=Math.max((high-low)*.12,high*.001),min=low-padding,max=high+padding;
  const zones=instrument?.zones.filter(zone=>zone.low<=max&&zone.high>=min)||[];
  const overlays=[['ema9','EMA 9',palette.muted],['ema21','EMA 21',palette.muted],['vwap','VWAP',palette.chartVwap]].flatMap(([id,name,color])=>{
    const values=indicators?.series?.[id];if(!values?.some(validIndicator))return [];
    if(id!=='vwap')return [{id,name,type:'line',data:values,showSymbol:false,connectNulls:false,lineStyle:{color,width:1.4,type:id==='ema21'?'dashed':'solid'},silent:true}];
    const groups=new Map();values.forEach((value,index)=>{const session=indicators.sessions?.[index]||candles[index]?.date;if(!groups.has(session))groups.set(session,Array(candles.length).fill(null));groups.get(session)[index]=value;});
    return [...groups].map(([session,data])=>({id:`vwap-${session}`,name,type:'line',data,showSymbol:false,connectNulls:false,lineStyle:{color,width:1.8},silent:true}));
  });
  const zoneAreas=zones.filter(zone=>zone.low!==zone.high), zoneLines=zones.filter(zone=>zone.low===zone.high);
  const anchors=[...new Set(anchorTimes)].map(at=>candles.findIndex(row=>row.timestamp===Date.parse(at)/1000)).filter(index=>index>=0);
  const eventIndex=eventMarker ? candles.findIndex(row=>row.timestamp===eventMarker.timestamp) : -1;
  const {ref,chart}=useChart({animation:false,textStyle:{fontFamily:'Inter, sans-serif'},grid:[{left:10,right:62,top:14,bottom:78},{left:10,right:62,bottom:32,height:30}],
    tooltip:{show:false},
    xAxis:[{type:'category',data:candles.map(row=>row.timestamp),boundaryGap:true,axisLabel:{show:false},axisTick:{show:false},axisLine:{show:false}},
      {type:'category',gridIndex:1,data:labels,axisLabel:{color:palette.muted,fontSize:10,lineHeight:13,hideOverlap:true,interval:Math.max(1,Math.floor(candles.length/4))},axisTick:{show:false},axisLine:{lineStyle:{color:palette.border}}}],
    yAxis:[{type:'value',position:'right',min,max,splitNumber:4,axisLabel:{color:palette.text,fontSize:11,hideOverlap:true,formatter:value=>Math.abs(value-lastClose)<(max-min)*.07?'':value.toFixed(2)},splitLine:{lineStyle:{color:palette.chartGrid}}},{type:'value',gridIndex:1,show:false}],
    series:[{id:'candles',type:'candlestick',data:candles.map(row=>row.ohlc),itemStyle:{color:palette.green,color0:palette.red,borderColor:palette.green,borderColor0:palette.red},barWidth:'66%',barMaxWidth:12,
      markArea:{silent:!onZoneSelect,data:zoneAreas.map(zone=>[{yAxis:zone.low,itemStyle:{color:zone.type==='S'?'#ef747324':zone.type==='D'?'#29c5b029':'#8f590024',
        ...(zone===focusZone&&{borderWidth:2,borderColor:palette.primary})}},{yAxis:zone.high}])},
      markLine:{silent:!onZoneSelect,symbol:['none','none'],label:{show:false},data:[{yAxis:lastClose,lineStyle:{color:palette.primary,type:'dotted',width:1},label:{show:true,position:'end',formatter:lastClose.toFixed(2),backgroundColor:palette.primary,color:palette.onPrimary,padding:[3,4],borderRadius:3,fontSize:10}},...zoneLines.map(zone=>({yAxis:zone.low,lineStyle:{color:zone.type==='S'?palette.red:zone.type==='D'?palette.green:palette.amber,width:zone===focusZone?3:1}})),
        ...anchors.map(index=>({xAxis:index,lineStyle:{color:palette.primary,type:'dashed',width:1}})),
        ...(eventIndex>=0?[{xAxis:eventIndex,lineStyle:{color:palette.amber,type:'dashed',width:2},
          label:{show:true,position:'insideEndTop',color:palette.amber,formatter:eventMarker.label,fontSize:10}}]:[])]}},
      {id:'volume',type:'bar',xAxisIndex:1,yAxisIndex:1,silent:true,data:candles.map(row=>({value:row.volume,itemStyle:{color:row.ohlc[1]>=row.ohlc[0]?palette.chartVolumeUp:palette.chartVolumeDown}}))},...overlays],
  });
  useEffect(()=>{
    if(!chart||!onZoneSelect)return;
    const select=event=>{
      const zone=event.componentType==='markArea'?zoneAreas[event.dataIndex]
        :event.componentType==='markLine'?zoneLines[event.dataIndex-1]:null;
      if(zone)onZoneSelect(zone);
    };
    chart.on('click',select);
    return ()=>{if(!chart.isDisposed())chart.off('click',select);};
  },[chart,onZoneSelect,zoneAreas,zoneLines]);
  return <div ref={ref} className="grid-mini-chart" role="img" data-candle-count={candles.length} data-history-from={candles[0].date} data-history-to={candles.at(-1).date} aria-label={`${symbol} ${timeframe} ${provider} chart · ${candles.length} available candles from ${candles[0].date} to ${candles.at(-1).date} · Last candle close ${lastClose.toFixed(2)} · ${zoneLabel} time${indicators?' · EMA 9/21 and VWAP when available':''}${eventIndex>=0?` · ${eventMarker.label} marker at ${clockStamp(eventMarker.time)} ${zoneLabel}`:''}`}/>;
}
