import {useEffect,useRef,useState} from 'react';
import * as echarts from 'echarts/core';
import {BarChart,CandlestickChart} from 'echarts/charts';
import {GridComponent,TooltipComponent,DataZoomComponent} from 'echarts/components';
import {CanvasRenderer} from 'echarts/renderers';
import {useDisplayTime} from './DisplayTime';
import {useChartPalette} from './appearance';
import {useOptions} from './useOptionChain';
import {contractLabel} from './data/option-chain.mjs';

echarts.use([BarChart,CandlestickChart,GridComponent,TooltipComponent,DataZoomComponent,CanvasRenderer]);

export default function OptionPremium({leg,frame,setFrame,onHistory}){
  const [refresh,reload]=useState(0);
  const data=useOptions('history?'+new URLSearchParams({key:leg.key,frame}),refresh,60000);
  useEffect(()=>{onHistory?.(data.candles?data:null);},[data.candles,data.key,data.frame,data.observedThrough,data.status,onHistory]);
  const bars=data.key===leg.key&&data.frame===frame?data.candles:null;
  const node=useRef(null),palette=useChartPalette(),{clockTime,zoneLabel,clockStamp}=useDisplayTime();
  const zoom=useRef(null),scope=leg.key+'|'+frame+'|'+data.day;
  const instance=useRef(null),ready=!!bars?.length;
  // Retain the canvas and observer across changing prices for this contract.
  useEffect(()=>{
    if(!node.current||!ready)return;
    const chart=echarts.init(node.current);
    instance.current=chart;
    chart.on('datazoom',()=>{
      const {start,end}=chart.getOption().dataZoom[0];
      zoom.current={scope,range:{start,end}};
    });
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect;
      if(width>0&&height>0&&(Math.round(width)!==chart.getWidth()||Math.round(height)!==chart.getHeight()))chart.resize();
    });
    observer.observe(node.current);
    return ()=>{observer.disconnect();chart.dispose();instance.current=null;};
  },[ready,scope]);
  useEffect(()=>{
    const chart=instance.current;
    if(!chart||!bars?.length)return;
    const range=zoom.current?.scope===scope?zoom.current.range:{};
    const labels=bars.map(b=>clockTime(b.timestamp*1000));
    const line={color:palette.chartGrid};
    chart.setOption({
      animation:false,backgroundColor:'transparent',
      grid:[{top:10,left:10,right:56,bottom:103},{height:39,left:10,right:56,bottom:56}],
      tooltip:{trigger:'axis',renderMode:'richText',confine:true,backgroundColor:palette.panel,textStyle:{color:palette.text},
        formatter:items=>{
          const bar=bars[items[0]?.dataIndex];
          if(!bar)return '';
          const [open,close,low,high]=bar.ohlc;
          return [clockStamp(bar.timestamp*1000)+' '+zoneLabel+(bar.partial?' · Partial':''),
            'Open '+open+'   High '+high,'Low '+low+'   Close '+close,'Volume '+bar.volume].join('\n');
        }},
      axisPointer:{link:[{xAxisIndex:'all'}]},
      xAxis:[0,1].map(i=>({type:'category',gridIndex:i,data:labels,axisLine:{lineStyle:line},axisTick:{show:false},
        axisLabel:{show:!!i,color:palette.muted,hideOverlap:true,fontSize:10}})),
      yAxis:[0,1].map(i=>({scale:i===0,position:'right',gridIndex:i,splitNumber:4,splitLine:{show:!i,lineStyle:line},
        axisLabel:{show:!i,color:palette.muted,fontSize:10,formatter:v=>'$'+v.toFixed(2)}})),
      dataZoom:[{type:'inside',...range,xAxisIndex:[0,1],zoomOnMouseWheel:'ctrl',moveOnMouseMove:false},
        {type:'slider',...range,xAxisIndex:[0,1],bottom:2,height:20,showDetail:false,borderColor:palette.border,
          fillerColor:palette.selection,dataBackground:{lineStyle:{color:palette.primary}}}],
      series:[{type:'candlestick',data:bars.map(b=>b.ohlc),itemStyle:{color:palette.green,color0:palette.red,borderColor:palette.green,borderColor0:palette.red}},
        {type:'bar',xAxisIndex:1,yAxisIndex:1,data:bars.map(b=>({value:b.volume,itemStyle:{color:b.ohlc[1]>=b.ohlc[0]?palette.chartVolumeUp:palette.chartVolumeDown}}))}]
    });
  },[bars,scope,palette,clockTime,zoneLabel,clockStamp]);
  return <div className="oc-history">
    <div className="oc-line"><h3>Premium &amp; volume</h3><div className="oc-switch">{['1m','2m','5m','15m'].map(f=>
      <button key={f} aria-pressed={f===frame} onClick={()=>setFrame(f)}>{f}</button>)}</div></div>
    {bars?.length?<div className="oc-canvas" ref={node} role="img" aria-label={contractLabel(leg)+' '+frame+' premium, '+bars.length+' candles'}/>:
      <p role="status">{data.status==='loading'?'Loading IBKR candles…':data.message||'No premium history available.'}</p>}
    <small>{bars?.length?<>IBKR · {data.day} · {frame} · USD per share · {bars.length} candles including available extended hours · {data.refreshing?'Refreshing · ':data.status!=='ok'?'Cached · ':''}Fetched {clockStamp(data.fetchedAt)} {zoneLabel}. Gaps omitted. </>:null}
      <button className="text-button" onClick={()=>reload(n=>n+1)}>Reload chart</button></small>
  </div>;
}
