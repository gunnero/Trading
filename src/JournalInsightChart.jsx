import {useEffect,useRef} from 'react';
import {init,use} from 'echarts/core';
import {BarChart,LineChart,ScatterChart} from 'echarts/charts';
import {GridComponent,TooltipComponent} from 'echarts/components';
import {CanvasRenderer} from 'echarts/renderers';
import {useChartPalette} from './appearance';
import {useDisplayTime} from './DisplayTime';
import {duration} from './data/journal.mjs';

use([BarChart,LineChart,ScatterChart,GridComponent,TooltipComponent,CanvasRenderer]);

const dayLabel=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const minutesLabel=minutes=>`${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(Math.floor(minutes%60)).padStart(2,'0')}`;

export default function JournalInsightChart({kind,points,basis,label,currency='USD'}){
  const node=useRef(null);
  const palette=useChartPalette();
  const {journalStamp,zoneLabel}=useDisplayTime();
  useEffect(()=>{
    const chart=init(node.current,null,{renderer:'canvas',devicePixelRatio:Math.min(devicePixelRatio||1,2)});
    const compactMoney=new Intl.NumberFormat('en-US',{style:'currency',currency,notation:'compact',maximumFractionDigits:1});
    const money=new Intl.NumberFormat('en-US',{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2});
    const isScatter=kind==='entry'||kind==='duration';
    const isDrawdown=kind==='drawdown';
    const drawdownBounds={max:0,min:({min})=>min===0?-1:min};
    const axisStyle={color:palette.muted,fontSize:11,hideOverlap:true};
    const gridLine={lineStyle:{color:palette.chartGrid}};
    const compactDate=x=>x==='Start'?x:dayLabel.format(new Date(x.length===10?x+'T12:00:00Z':x));
    const formatX=kind==='entry'?minutesLabel:kind==='duration'?duration:compactDate;
    const xAxis=isScatter?{type:'value',
      min:kind==='entry'?({min})=>Math.max(0,Math.floor(min/30)*30-30):0,
      max:kind==='entry'?({max})=>Math.min(1440,Math.ceil(max/30)*30+30):undefined,
      splitNumber:5,splitLine:gridLine,axisLabel:{...axisStyle,formatter:formatX}}
      :{type:'category',data:points.map(point=>point.x),boundaryGap:!isDrawdown,
        axisLine:{onZero:false,lineStyle:{color:palette.chartAxis}},axisTick:{show:false},axisLabel:{...axisStyle,formatter:formatX}};
    const type=isScatter?'scatter':isDrawdown?'line':'bar';
    chart.setOption({
      animation:false,grid:{left:8,right:13,top:14,bottom:9,containLabel:true},
      textStyle:{fontFamily:'Inter, sans-serif'},
      xAxis,yAxis:{type:'value',...(isDrawdown?drawdownBounds:{}),
        splitNumber:4,splitLine:gridLine,axisLabel:{...axisStyle,formatter:compactMoney.format}},
      tooltip:{backgroundColor:palette.panel,borderColor:palette.border,textStyle:{color:palette.text},
        trigger:isScatter?'item':'axis',confine:true,renderMode:'richText',formatter:items=>{
          const point=points[(Array.isArray(items)?items[0]:items)?.dataIndex];
          if(!point)return '';
          const title=point.name||(!isDrawdown||point.x==='Start'?point.x:journalStamp(point.x)+' '+zoneLabel);
          return `${title}\n${point.y===null?'—':money.format(point.y)} ${basis}`;
        }},
      series:[{type,showSymbol:false,symbolSize:6,barMaxWidth:18,step:isDrawdown?'end':undefined,
        lineStyle:{color:palette.red,width:2},areaStyle:isDrawdown?{color:palette.red,opacity:.12}:undefined,
        data:points.map(({x,y})=>({value:isScatter?[x,y]:y,itemStyle:{color:y>0?palette.green:y<0?palette.red:palette.muted,opacity:isScatter?.72:1}}))}],
    });
    const resize=new ResizeObserver(()=>chart.resize());resize.observe(node.current);
    return()=>{resize.disconnect();chart.dispose();};
  },[kind,points,basis,currency,palette,journalStamp,zoneLabel]);
  return <div ref={node} className="jt-insight-chart" role="img" aria-label={`${label} in ${currency}, ${basis} basis, ${points.length} data points`}/>;
}
