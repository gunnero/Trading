import {lazy,Suspense,useMemo} from 'react';
import {InsightPanel,JournalCalendar,OutcomeBar} from './JournalDashboard';
import {cfdDaily,cfdPerformance} from './data/trading212-cfd.mjs';

const Curve=lazy(()=>import('./JournalCurve'));
const tone=value=>value>0?'green':value<0?'red':'';
const percent=value=>value===null?'—':value.toFixed(1)+'%';

export default function Trading212CfdPerformance({closes,currency,range,month,limitMonths,onMonth,day,onDay}){
  const filtered=useMemo(()=>day?closes.filter(close=>close.date===day):closes,[closes,day]);
  const stats=useMemo(()=>cfdPerformance(filtered),[filtered]);
  const calendarStats=useMemo(()=>cfdDaily(closes.filter(close=>close.date.startsWith(month))),[closes,month]);
  const daily=useMemo(()=>stats.series.map(({date,reported})=>({x:date,y:reported})),[stats.series]);
  const amount=useMemo(()=>new Intl.NumberFormat('en-US',{style:'currency',currency,minimumFractionDigits:0,maximumFractionDigits:2}),[currency]);
  const signed=value=>value==null?'—':(value>0?'+':'')+amount.format(value);
  const chart={basis:'reported',currency,formatValue:signed};
  const caption=`Reported P/L · ${currency}`;
  const drawdown=stats.drawdown.reduce((lowest,{y})=>Math.min(lowest,y),0);
  return <>
    <dl className="jt-metrics journal-stats">
      <div className="jt-metric-lead"><dt>Reported P/L</dt><dd className={tone(stats.reported)}>{signed(stats.reported)}</dd>
        <dd className="jt-metric-detail">{stats.closed.toLocaleString()} closed-position records · {currency}</dd></div>
      <div><dt>Trade win rate</dt><dd>{percent(stats.winRate)}</dd>
        <dd className="jt-metric-detail"><OutcomeBar win={stats.wins} flat={stats.flat} loss={stats.losses}/></dd></div>
      <div><dt>Profit factor</dt><dd>{stats.profitFactor?.toFixed(2)??'—'}</dd>
        <dd className="jt-metric-detail">Reported P/L</dd></div>
      <div><dt>Day win rate</dt><dd>{percent(stats.dayWinRate)}</dd>
        <dd className="jt-metric-detail"><OutcomeBar win={stats.winsByDay} flat={stats.flatByDay} loss={stats.lossesByDay}/></dd></div>
      <div><dt>Average win / loss</dt><dd>{stats.avgWin!==null&&stats.avgLoss!==null?(stats.avgWin/Math.abs(stats.avgLoss)).toFixed(2):'—'}</dd>
        <dd className="jt-metric-detail"><b className="green">{signed(stats.avgWin)}</b><b className="red">{signed(stats.avgLoss)}</b></dd></div>
    </dl>
    <div className="jt-analysis cfd-analysis">
      <section className="jt-panel jt-curve">
        <header><h3>Cumulative recorded CFD P/L</h3>{stats.closed>0&&<strong className={'jt-total '+tone(stats.reported)}>{signed(stats.reported)}</strong>}</header>
        {stats.closed>0?<Suspense fallback={<div className="jt-chart-empty">Loading chart…</div>}><Curve series={stats.exits} basis="reported" currency={currency}/></Suspense>:
          <div className="jt-chart-empty">No closed positions in this selection.</div>}
        <small>Trading 212 Total result · {currency} · Recorded closes</small>
      </section>
      <InsightPanel {...chart} kind="drawdown" title="Drawdown" points={stats.drawdown} value={stats.closed?drawdown:undefined} caption={`${caption} · From the highest cumulative result in this range`}/>
      <InsightPanel {...chart} kind="daily" title="Daily P/L" points={daily} caption={`${caption} · Skopje exit dates`}/>
      <JournalCalendar {...chart} stats={calendarStats} month={month} selected={day} range={range} limitMonths={limitMonths}
        onMonth={onMonth} onSelect={onDay}/>
      <InsightPanel {...chart} kind="entry" title="P/L by entry time" points={stats.entries} caption={`${caption} · Position open time in Skopje`}/>
      <InsightPanel {...chart} kind="duration" title="P/L by holding time" points={stats.holds} caption={`${caption} · Time from position open to recorded close`}/>
    </div>
  </>;
}
