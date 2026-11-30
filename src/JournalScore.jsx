import {useEffect,useRef} from 'react';
import {init,use} from 'echarts/core';
import {RadarChart} from 'echarts/charts';
import {RadarComponent} from 'echarts/components';
import {CanvasRenderer} from 'echarts/renderers';
import {useChartPalette} from './appearance';
import {money} from './data/journal.mjs';

use([RadarChart,RadarComponent,CanvasRenderer]);

const unavailable={
  empty:'No closed trades in this selection.',
  fees:'Recorded fees are missing from one or more closed trades.',
  outcomes:'The score requires at least one winning and one losing close after fees.',
};

function ScoreRadar({metrics}){
  const node=useRef(null);
  const palette=useChartPalette();
  useEffect(()=>{
    const chart=init(node.current,null,{renderer:'canvas',devicePixelRatio:Math.min(devicePixelRatio||1,2)});
    chart.setOption({
      animation:false,
      radar:{
        center:['50%','51%'],radius:'60%',splitNumber:4,axisNameGap:7,
        indicator:metrics.map(({axis})=>({name:axis,max:100})),
        axisName:{color:palette.text,fontSize:11,fontFamily:'Inter, sans-serif'},
        axisLine:{lineStyle:{color:palette.chartGrid}},
        splitLine:{lineStyle:{color:palette.chartGrid}},
        splitArea:{areaStyle:{color:['transparent',palette.chartGrid+'22']}},
      },
      series:[{type:'radar',silent:true,data:[{value:metrics.map(metric=>metric.score)}],
        symbol:'circle',symbolSize:5,itemStyle:{color:palette.primary},
        lineStyle:{color:palette.primary,width:2},areaStyle:{color:palette.primary,opacity:.22}}],
    });
    const resize=new ResizeObserver(()=>chart.resize());
    resize.observe(node.current);
    return()=>{resize.disconnect();chart.dispose();};
  },[metrics,palette]);
  return <div className="jt-score-radar" ref={node} aria-hidden="true"/>;
}

function metricValue({value,format}){
  if(value===null)return 'No drawdown';
  if(format==='money')return money(value);
  if(format==='percent')return value.toFixed(1)+'%';
  return value.toFixed(2)+'×';
}

export default function JournalScore({result}){
  return <section className="jt-panel jt-score" aria-label="DESK Score">
    <header><h3>DESK Score</h3><small>After recorded fees</small></header>
    <div className="jt-score-body">
      <div className="jt-score-overview">
        <div className="jt-score-value">{result.score??'—'}{result.metrics&&<small> / 100</small>}</div>
        {result.metrics&&<meter min="0" max="100" value={result.score} aria-label="DESK Score out of 100"/>}
        <p>{result.closed} {result.closed===1?'close':'closes'} · {result.activeDays} active {result.activeDays===1?'day':'days'}</p>
        {result.metrics&&result.smallSample&&<small className="amber">Small sample</small>}
        {result.reason&&<p>{unavailable[result.reason]}</p>}
      </div>
      {result.metrics&&<>
        <ScoreRadar metrics={result.metrics}/>
        <dl className="jt-score-metrics">
          {result.metrics.map(metric=><div key={metric.label}>
            <dt>{metric.label}</dt><dd>{metricValue(metric)}</dd>
            <dd aria-label={Math.round(metric.score)+' out of 100'}>{Math.round(metric.score)}<span>/100</span></dd>
          </div>)}
        </dl>
      </>}
    </div>
    <details className="jt-score-method">
      <summary>How it’s scored</summary>
      <p>DESK averages six equally weighted measures from the filtered closed records. The small-sample label appears below 20 closes or 5 active exit days.</p>
      <ul>
        <li><b>Win rate and positive days.</b> Winning closes and profitable Skopje exit days as percentages. Flat outcomes count in each total.</li>
        <li><b>Profit factor and average win / loss.</b> Total gains divided by total losses, and average gain divided by average loss. Each ratio is converted to its share of the sum of itself and 1, so a ratio of 1 scores 50.</li>
        <li><b>Maximum drawdown.</b> The largest dollar drop from the highest cumulative net P/L, starting at zero and grouping exits at the same timestamp. The score is 100 times the share of total losing dollars that falls outside that drawdown, with a floor of 0.</li>
        <li><b>Recovery factor.</b> Net P/L divided by maximum drawdown. Zero scores 50 and signed ratios move toward 100 or 0 according to their magnitude. With zero drawdown, a positive result scores 100 and a flat result scores 50.</li>
      </ul>
    </details>
  </section>;
}
