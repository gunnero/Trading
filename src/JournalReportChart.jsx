import {useEffect,useRef} from 'react';
import {init,use} from 'echarts/core';
import {BarChart,LineChart} from 'echarts/charts';
import {GridComponent,TooltipComponent} from 'echarts/components';
import {CanvasRenderer} from 'echarts/renderers';
import {useChartPalette} from './appearance';
import {money} from './data/journal.mjs';

use([BarChart,LineChart,GridComponent,TooltipComponent,CanvasRenderer]);

const compactDollars = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:1});
const axisValue = (value,format) => format==='money'?compactDollars.format(value):format==='percent'?value+'%':value;
const pointValue = (value,format) => value==null?'—':format==='money'?money(value):format==='percent'?value.toFixed(1)+'%'
  :format==='ratio'?value.toFixed(2)+'×':value.toLocaleString('en-US');

export default function JournalReportChart({rows,metric,label,bounds}) {
  const node=useRef(null), palette=useChartPalette();
  useEffect(()=>{
    const chart=init(node.current,null,{renderer:'canvas',devicePixelRatio:Math.min(devicePixelRatio||1,2)});
    const bar=metric.chart!=='line';
    const tick={color:palette.muted,fontSize:11,hideOverlap:true};
    chart.setOption({
      animation:false, grid:{left:10,right:14,top:13,bottom:10,containLabel:true},
      textStyle:{fontFamily:'Inter, sans-serif'},
      xAxis:{type:'category',boundaryGap:bar,data:rows.map(row=>row.label),axisLabel:tick,axisTick:{show:false},
        axisLine:{onZero:false,lineStyle:{color:palette.chartAxis}}},
      yAxis:{type:'value',min:bounds?.min??(metric.format==='percent'?0:undefined),max:bounds?.max??(metric.format==='percent'?100:undefined),
        splitNumber:4,interval:metric.format==='percent'?25:undefined,minInterval:metric.format==='count'?1:undefined,axisLabel:{...tick,formatter:value=>axisValue(value,metric.format)},splitLine:{lineStyle:{color:palette.chartGrid}}},
      tooltip:{trigger:'axis',confine:true,renderMode:'richText',backgroundColor:palette.panel,borderColor:palette.border,textStyle:{color:palette.text},
        formatter:items=>{
          const row=rows[items[0]?.dataIndex];
          return row ? row.label+'\n'+label+'  '+pointValue(row[metric.key],metric.format) : '';
        }},
      series:[{type:bar?'bar':'line',barMaxWidth:27,step:bar?undefined:'end',showSymbol:rows.length<=16,symbolSize:5,
        lineStyle:{color:palette.primary,width:2},areaStyle:bar?undefined:{color:palette.primary,opacity:.13},
        data:rows.map(row=>({value:row[metric.key],itemStyle:{color:!bar||metric.format!=='money'?palette.primary
          :row[metric.key]<0?palette.red:palette.green}}))}],
    });
    const resize=new ResizeObserver(()=>chart.resize());resize.observe(node.current);
    return()=>{resize.disconnect();chart.dispose();};
  },[rows,metric,palette,label,bounds]);
  return <div ref={node} className="jr-chart" role="img" aria-label={label}/>;
}
