import {TableScroll} from './TableScroll';
import {JournalCenter} from './JournalCenter';
import {RecordTable} from './RecordTable';
import {visiblePoll} from './visiblePoll';
import {lazy,Suspense,useEffect,useMemo,useState} from 'react';
import {Printer} from '@phosphor-icons/react';
import {PageHeader,useSectionNavigation} from './PageHeader';
import {useMinuteClock} from './Feeds';
import {JournalFilters} from './JournalDashboard';
import JournalReportCalendar from './JournalReportCalendar';
import JournalRecaps from './JournalRecaps';
import {ibkrRequest} from './IbkrConnection';
import {journalBroker} from './data/journal-brokers.mjs';
import {duration,journalAccountKey,journalDateInRange,journalDay,journalPeriodRange,matchesJournalFilters,money} from './data/journal.mjs';
import {compareReportGroups,groupReport,previousReportRange,reportDayLabel,reportRows,reportSeries,reportStreaks,summarizeReport} from './data/journal-reports.mjs';
import './journal-reports.css';

const Chart=lazy(()=>import('./JournalReportChart'));
const emptyTrades=[];
const sources={trades:'Vanquish',ibkr:'IBKR',broker:'Trading 212 option imports',other:'Other imports'};
const views=[['performance','Performance'],['overview','Overview'],['time','Day & time'],['symbols','Symbols'],['risk','Risk'],
  ['strategy','Strategies'],['outcomes','Wins & losses'],['compare','Compare'],['calendar','Calendar'],['recaps','Recaps & insights']];
const dimensions={
  time:[['weekday','Exit weekday'],['month','Exit month'],['entry','Entry hour'],['duration','Holding time']],
  symbols:[['symbol','Underlying'],['instrument','Call or put'],['premium','Entry premium']],
  risk:[['quantity','Contracts per record'],['position','Opening premium value'],['risk','Realized R']],
  strategy:[['strategy','Entry review']],
};
const dimensionNotes={
  weekday:'Weekdays use Skopje exit dates.',
  entry:'Entry hours use the Skopje clock.',
  premium:'Entry premium is the recorded price per underlying share.',
  position:'Opening premium value is entry price × matched contracts × multiplier. For shorts, it measures premium received.',
  risk:'Realized R uses recorded initial risk and the selected P/L basis. Missing inputs appear under Unavailable.',
  strategy:'Entry groups use Followed plan, Early entry, Chased entry and the four saved rule checks. Conflicting and unclassified reviews have their own rows.',
};
const metrics=Object.fromEntries([
  ['cumulative','Cumulative P/L','money','line'],['total','P/L','money'],['drawdown','Drawdown','money','line'],
  ['winRate','Win rate','percent'],['count','Closed records','count'],['payoff','Average win / loss','ratio'],
  ['contracts','Matched contracts','count'],['average','Average P/L','money'],
].map(([key,label,format,chart])=>[key,{key,label,format,chart}]));

const count = new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
const metricValue = (value,format) => {
  if (value==null) return '—';
  if (format==='money') return money(value);
  if (format==='percent') return value.toFixed(1)+'%';
  if (format==='ratio') return value.toFixed(2)+'×';
  if (format==='r') return value.toFixed(2)+'R';
  if (format==='time') return duration(value);
  return count.format(value);
};
const closeCount=value=>count.format(value)+(value===1?' close':' closes');
const tone=value=>value>0?'green':value<0?'red':'';
const inRange=(trade,range)=>journalDateInRange(journalDay(trade.exitAt||trade.entryAt),range);
function rangeLabel(range){
  if(!range?.from)return 'All saved dates';
  const first=reportDayLabel(range.from);
  return range.from===range.to?first:first+' – '+reportDayLabel(range.to);
}

function Switches({items,value,onChange,label}) {
  return <div className="jr-switches" role="group" aria-label={label}>{items.map(([key,text])=><button key={key} type="button" aria-pressed={value===key}
    onClick={()=>onChange(key)}>{text}</button>)}</div>;
}

function ChartPanel({rows,value,onChange,options,label,bounds}) {
  const metric=metrics[value], title=label&&!onChange?label+' · '+metric.label:metric.label;
  const ready=rows.some(row=>row[value]!=null);
  return <section className="jt-panel jr-chart-panel">
    <header><h3 className={onChange?'jr-print-chart-title':undefined}>{title}</h3>{onChange&&<select aria-label={label+' metric'} value={value} onChange={event=>onChange(event.target.value)}>
      {options.map(key=><option key={key} value={key}>{metrics[key].label}</option>)}
    </select>}</header>
    {ready?<Suspense fallback={<div className="jt-chart-empty">Loading chart…</div>}><Chart rows={rows} metric={metric} label={title} bounds={bounds}/></Suspense>
      :<p className="jt-chart-empty">{rows.length?'This metric is unavailable for this selection.':'No closed records in this selection.'}</p>}
  </section>;
}

function Tiles({items,label}) {
  return <dl className="jr-tiles" aria-label={label}>{items.map(([name,value,detail,color])=><div key={name}>
    <dt>{name}</dt><dd className={color}>{value}</dd>{detail&&<dd className="jr-note">{detail}</dd>}
  </div>)}</dl>;
}

function StatPanel({title,items}) {
  return <section className="jt-panel jr-stat-panel"><header><h3>{title}</h3></header>
    <dl>{items.map(([name,value,format])=><div key={name}><dt>{name}</dt><dd className={format==='money'?tone(value):undefined}>{metricValue(value,format)}</dd></div>)}</dl>
  </section>;
}

function GroupTable({rows,label,title='Breakdown',basis}) {
  return <section className="jt-panel jr-table-panel"><header><h3>{title}</h3></header>
    {rows.length?<RecordTable label={title} className="jr-table-scroll" rows={rows} columns={[
      [label,r=>r.label],[basis+' P/L',r=>r.total],['Records',r=>r.count],['Win rate',r=>r.winRate],
      ['Contracts',r=>r.contracts],['Avg win',r=>r.averageWin],['Avg loss',r=>r.averageLoss]
    ]}>{row=><tr key={row.key}><th scope="row">{row.label}</th><td className={tone(row.total)}>{money(row.total)}</td>
      <td>{count.format(row.count)}</td><td>{metricValue(row.winRate,'percent')}</td><td>{count.format(row.contracts)}</td>
      <td>{money(row.averageWin)}</td><td>{money(row.averageLoss)}</td></tr>}</RecordTable>:<p className="jr-note">No closed records in this selection.</p>}
  </section>;
}

function TradeTable({rows,basis,onTrade}) {
  return <section className="jt-panel jr-table-panel"><header><h3>Closed records</h3></header>
    {rows.length?<RecordTable label="Closed trade records" className="jr-table-scroll jr-records-scroll" rows={rows.slice().reverse()} columns={[
      ['Exit date',r=>r.day],['Contract',r=>[r.trade.symbol,r.trade.strike,r.trade.optionType].join(' ')],
      ['Account',r=>r.trade.account],['Contracts',r=>r.trade.quantity],['Hold time',r=>r.seconds],
      [basis==='net'?'Net P/L':'Gross P/L',r=>r[basis]]
    ]}>{row=>{
        const {trade}=row;
        const contract=trade.symbol+' '+trade.strike+' '+(trade.optionType==='CALL'?'Call':'Put');
        return <tr key={trade.id}><td>{reportDayLabel(row.day)}</td><th scope="row">{onTrade?<button className="text-button" onClick={()=>onTrade(trade.id)}>{contract}</button>:contract}</th>
          <td>{trade.account}</td><td>{trade.quantity}</td><td>{duration(row.seconds)}</td><td className={tone(row[basis])}>{money(row[basis])}</td></tr>;
      }}</RecordTable>:<p className="jr-note">No closed records in this selection.</p>}
  </section>;
}

function Performance({rows,basis,onTrade}) {
  const [grain,setGrain]=useState('day'),[left,setLeft]=useState('cumulative'),[right,setRight]=useState('winRate'),[detail,setDetail]=useState('summary');
  const result=useMemo(()=>summarizeReport(rows,basis),[rows,basis]);
  const daily=useMemo(()=>reportSeries(groupReport(rows,'day',basis),basis),[rows,basis]);
  const series=useMemo(()=>grain==='day'?daily:reportSeries(groupReport(rows,grain,basis),basis),[daily,grain,rows,basis]);
  const choice=['cumulative','total','drawdown','winRate','count','payoff','average','contracts'];
  const bestDrawdown=result.total===null?null:daily.reduce((worst,item)=>Math.min(worst,item.drawdown),0);
  return <>
    <div className="jr-section-tools"><Switches label="Chart interval" value={grain} onChange={setGrain} items={ [['day','By day'],['month','By month']] }/></div>
    <div className="jr-charts jr-charts-lead">
      <ChartPanel label="Primary chart" rows={series} value={left} options={choice} onChange={setLeft}/>
      <ChartPanel label="Secondary chart" rows={series} value={right} options={choice} onChange={setRight}/>
    </div>
    <p className="jr-note">Charts plot active exit {grain==='day'?'dates':'months'} in Skopje.</p>
    <Switches label="Performance detail" value={detail} onChange={setDetail} items={ [['summary','Summary'],['days','Days'],['trades','Trades']] }/>
    {detail==='summary'&&<div className="jr-charts">
      <StatPanel title="Trade performance" items={[
        ['Average P/L per record',result.average,'money'],['Profit factor',result.profitFactor,'ratio'],['Average win / loss',result.payoff,'ratio'],
        ['Average holding time',result.averageHold,'time'],['Average realized R ('+result.riskCount+' records)',result.averageRisk,'r'],
      ]}/>
      <StatPanel title="Daily performance" items={[
        ['Active exit days',result.days],['Average daily P/L',result.total===null?null:result.total/result.days,'money'],
        ['Matched contracts per active day',result.days?result.contracts/result.days:null],['Max drawdown at day close',bestDrawdown,'money'],
      ]}/>
    </div>}
    {detail==='days'&&<GroupTable rows={daily} label="Exit date" title="Daily results" basis={basis==='net'?'Net':'Gross'}/>}
    {detail==='trades'&&<TradeTable rows={rows} onTrade={onTrade} basis={basis}/>}
  </>;
}

function Overview({result,rows,basis,open}) {
  const days=groupReport(rows,'day',basis),months=groupReport(rows,'month',basis).filter(month=>month.total!==null);
  const ranked=months.slice().sort((a,b)=>b.total-a.total);
  const best=ranked[0],worst=ranked.at(-1),daysKnown=result.total!==null;
  return <>
    <Tiles label="Active month highlights" items={[
      ['Best active month',money(best?.total??null),best?.label,tone(best?.total)],
      ['Lowest active month',money(worst?.total??null),worst?.label,tone(worst?.total)],
      ['Average per active month',money(months.length&&daysKnown?result.total/months.length:null),months.length&&daysKnown?months.length+' active months':null],
    ]}/>
    <ReportStatistics result={result} rows={rows} basis={basis} open={open} days={days}/>
  </>;
}

function ReportStatistics({result,rows,basis,open,days}){
  const daysKnown=result.total!==null;
  const tradeStreak=daysKnown?reportStreaks(rows.map(row=>row[basis])):{};
  const dayStreak=daysKnown?reportStreaks(days.map(day=>day.total)):{};
  const dailyDrawdown=daysKnown?reportSeries(days,basis):[];
  const maxDrawdown=daysKnown?dailyDrawdown.reduce((worst,day)=>Math.min(worst,day.drawdown),0):null;
  const avgDrawdown=daysKnown?dailyDrawdown.reduce((sum,day)=>sum+day.drawdown,0)/dailyDrawdown.length:null;
  return <div className="jr-charts">
      <StatPanel title="Trade statistics" items={[
        ['Closed records',result.count],['Open records',open],['Winning records',result.wins],['Losing records',result.losses],['Flat records',result.flat],
        ['Total recorded fees',result.fees,'money'],['Largest win',result.largestWin,'money'],['Largest loss',result.largestLoss,'money'],
        ['Average win',result.averageWin,'money'],['Average loss',result.averageLoss,'money'],['Average holding time',result.averageHold,'time'],
        ['Longest winning streak',tradeStreak.maxWin],['Longest losing streak',tradeStreak.maxLoss],
      ]}/>
      <StatPanel title="Session statistics" items={[
        ['Active exit days',result.days],['Positive days',daysKnown?days.filter(day=>day.total>0).length:null],
        ['Negative days',daysKnown?days.filter(day=>day.total<0).length:null],['Flat days',daysKnown?days.filter(day=>day.total===0).length:null],
        ['Average daily P/L',daysKnown?result.total/result.days:null,'money'],['Matched contracts',result.contracts],
        ['Average daily contracts',result.days?result.contracts/result.days:null],['Profit factor',result.profitFactor,'ratio'],
        ['Average realized R ('+result.riskCount+' records)',result.averageRisk,'r'],
        ['Longest positive-day streak',dayStreak.maxWin],['Longest negative-day streak',dayStreak.maxLoss],
        ['Max drawdown at day close',maxDrawdown,'money'],['Average drawdown at day close',avgDrawdown,'money'],
      ]}/>
    </div>;
}

function CrossAnalysis({groups,basis}) {
  const [value,setValue]=useState('total');
  const symbols=[...new Set(groups.flatMap(group=>group.rows.map(row=>row.trade.symbol)))].sort();
  const top=groupReport(groups.flatMap(group=>group.rows),'symbol',basis).sort((a,b)=>b.count-a.count).slice(0,8);
  if(!top.length)return null;
  return <section className="jt-panel jr-table-panel"><header><h3>Entry review by underlying</h3>
    <Switches label="Cross analysis metric" value={value} onChange={setValue} items={ [['total','P/L'],['winRate','Win rate'],['count','Records']] }/>
  </header>
    {symbols.length>top.length&&<small>Showing the 8 underlyings with the most closed records.</small>}
    <TableScroll className="jr-table-scroll" label="Entry review by underlying"><table><thead><tr>
      <th scope="col">Entry review</th>{top.map(symbol=><th scope="col" key={symbol.key}>{symbol.label}</th>)}
    </tr></thead><tbody>{groups.map(group=>{
      const bySymbol=new Map(groupReport(group.rows,'symbol',basis).map(symbol=>[symbol.key,symbol]));
      return <tr key={group.key}><th scope="row">{group.label}</th>{top.map(symbol=>{
        const cell=bySymbol.get(symbol.key)?.[value]??null;
        return <td key={symbol.key} className={value==='total'?tone(cell):''}>{metricValue(cell,metrics[value].format)}</td>;
      })}</tr>;
    })}</tbody></table></TableScroll>
  </section>;
}

function Breakdown({rows,basis,view}) {
  const choices=dimensions[view];
  const [dimension,setDimension]=useState(choices[0][0]),[limit,setLimit]=useState(10);
  const [left,setLeft]=useState('total'),[right,setRight]=useState('winRate');
  const grouped=useMemo(()=>groupReport(rows,dimension,basis),[rows,dimension,basis]);
  const limited=useMemo(()=>{
    if(dimension!=='symbol')return grouped;
    const top=grouped.slice().sort((a,b)=>b.count-a.count);
    return limit?top.slice(0,limit):top;
  },[grouped,dimension,limit]);
  const available=limited.filter(group=>group.total!==null).sort((a,b)=>b.total-a.total);
  const byRate=limited.filter(group=>group.winRate!==null).sort((a,b)=>b.winRate-a.winRate||b.count-a.count);
  const active=limited.slice().sort((a,b)=>b.count-a.count)[0];
  const coverage=group=>group?closeCount(group.count):null;
  const highlight=(label,group,value,format)=>[label,group?.label??'—',group?metricValue(value,format)+' · '+coverage(group):null];
  return <>
    <div className="jr-section-tools">
      {choices.length>1&&<Switches items={choices} value={dimension} onChange={setDimension} label="Group results by"/>}
      {dimension==='symbol'&&<label className="jr-inline-field">Show <select value={limit} onChange={event=>setLimit(Number(event.target.value))}>
        <option value={10}>Top 10 by closes</option><option value={20}>Top 20 by closes</option><option value={0}>All underlyings</option>
      </select></label>}
    </div>
    {dimensionNotes[dimension]&&<p className="jr-note">{dimensionNotes[dimension]}</p>}
    {limited.length>1&&<Tiles label="Breakdown highlights" items={[
      highlight('Highest P/L',available[0],available[0]?.total,'money'),
      highlight('Lowest P/L',available.at(-1),available.at(-1)?.total,'money'),
      ['Most active',active?.label??'—',coverage(active)],
      highlight('Highest win rate',byRate[0],byRate[0]?.winRate,'percent'),
    ]}/>}
    <div className="jr-charts jr-charts-lead">
      <ChartPanel label="Primary breakdown" rows={limited} value={left} options={['total','count','average','contracts','payoff']} onChange={setLeft}/>
      <ChartPanel label="Secondary breakdown" rows={limited} value={right} options={['winRate','count','average','payoff']} onChange={setRight}/>
    </div>
    <GroupTable rows={limited} label={choices.find(([key])=>key===dimension)[1]} basis={basis==='net'?'Net':'Gross'}/>
    {view==='strategy'&&<CrossAnalysis groups={grouped} basis={basis}/>}
  </>;
}

function Outcomes({rows,basis,missingFees}) {
  if(missingFees&&basis==='net')return <p className="jr-note">Net wins and losses require known fees for every selected close.</p>;
  const wins=rows.filter(row=>row[basis]>0),losses=rows.filter(row=>row[basis]<0);
  return <>
    <p className="jr-note">{rows.length-wins.length-losses.length} flat records · outcomes use {basis} P/L.</p>
    <div className="jr-charts">{[['Wins',wins],['Losses',losses]].map(([label,subset])=>{
      const total=summarizeReport(subset,basis);
      return <div className="jr-outcome" key={label}>
        <StatPanel title={label+' · '+closeCount(subset.length)} items={[
          ['Total P/L',total.total,'money'],['Average P/L',total.average,'money'],['Recorded fees',total.fees,'money'],
          ['Matched contracts',total.contracts],['Average holding time',total.averageHold,'time'],
        ]}/>
        <ChartPanel rows={reportSeries(groupReport(subset,'day',basis),basis)} value="cumulative" label={label}/>
      </div>;
    })}</div>
  </>;
}

const defaultComparisonGroup={symbols:[],tags:[],side:'',outcome:'',from:'',to:''};
const comparisonSides=[['','All sides'],['long','Long'],['short','Short']];
const comparisonOutcomes=[['','All outcomes'],['1','Profitable'],['-1','Losing'],['0','Flat']];
const defaultComparison=()=>[{...defaultComparisonGroup},{...defaultComparisonGroup}];

function OutcomePanel({result,title='Trade outcomes'}){
  const winRate=result.winRate;
  const flatEnd=winRate===null?0:winRate+100*result.flat/result.count;
  return <section className="jt-panel jr-outcome-panel">
    <header><h3>{title}</h3></header>
    {winRate===null?<p className="jr-note">{result.count?'Trade outcomes require recorded fees for all selected closes.':'No closed records in this selection.'}</p>:
      <div className="jr-outcome-body">
        <div className="jr-outcome-ring" style={{'--jr-winning':winRate+'%','--jr-flat-end':flatEnd+'%'}} aria-hidden="true">
          <div><strong>{metricValue(winRate,'percent')}</strong><small>Win rate</small></div>
        </div>
        <dl className="jr-outcome-counts" aria-label={'Win rate '+metricValue(winRate,'percent')}>
          {[['Winning',result.wins,'win'],['Losing',result.losses,'loss'],['Flat',result.flat,'flat']].map(([label,value,style])=>
            <div key={label}><dt><i className={'jr-outcome-'+style}/>{label}</dt><dd>{count.format(value)}</dd></div>)}
        </dl>
      </div>}
  </section>;
}

function ComparisonChoices({label,values,choices,onChange}){
  const available=[...new Set([...choices,...values])];
  return <details className="jr-compare-choices">
    <summary><span>{label}</span><span className="jr-compare-choice-count">{values.length?values.length+' selected':'All'}</span></summary>
    <div role="group" aria-label={label}>
      {available.length?available.map(choice=><label key={choice}><input type="checkbox" checked={values.includes(choice)}
        onChange={event=>onChange(event.target.checked?[...values,choice]:values.filter(value=>value!==choice))}/>{choice}</label>):
        <span className="jr-note">No saved {label.toLowerCase()}.</span>}
    </div>
  </details>;
}

function ComparisonFields({label,group,defaults,symbols,tags,invalid,onChange}){
  const select=(key,name,options)=><label>{name}<select aria-label={name} value={group[key]} onChange={event=>onChange(key,event.target.value)}>
    {options.map(([value,text])=><option key={value} value={value}>{text}</option>)}
  </select></label>;
  const date=(key,name)=><label>{name}<input type="date" aria-label={name} value={group[key]} aria-invalid={invalid||undefined}
    onChange={event=>onChange(key,event.target.value)}/></label>;
  return <fieldset className="jr-compare-group">
    <legend>{label}</legend>
    <p className="jr-note">Default dates · {comparisonRangeLabel(defaults)}</p>
    <div className="jr-compare-fields">
      <ComparisonChoices label="Symbols" values={group.symbols} choices={symbols} onChange={value=>onChange('symbols',value)}/>
      <ComparisonChoices label="Tags" values={group.tags} choices={tags} onChange={value=>onChange('tags',value)}/>
      {select('side','Side',comparisonSides)}{select('outcome','Trade P/L',comparisonOutcomes)}
      {date('from','Start date')}{date('to','End date')}
    </div>
    {invalid&&<p className="amber" role="alert">Start date must be on or before the end date.</p>}
  </fieldset>;
}

function comparisonRangeLabel(range){
  if(range.from&&range.to)return rangeLabel(range);
  if(range.from)return 'From '+reportDayLabel(range.from);
  if(range.to)return 'Through '+reportDayLabel(range.to);
  return 'All saved dates';
}

function comparisonScope(group,range){
  return [comparisonRangeLabel(range),group.symbols.join(', '),group.tags.join(', '),
    group.side&&comparisonSides.find(([key])=>key===group.side)[1],
    group.outcome&&comparisonOutcomes.find(([key])=>key===group.outcome)[1]].filter(Boolean).join(' · ');
}

function Compare({rows,range,displayBasis,applied,setApplied}){
  const [draft,setDraft]=useState(applied),[errors,setErrors]=useState([]);
  const labels=['Group A','Group B'];
  const defaults=useMemo(()=>[range,previousReportRange(range)||range],[range]);
  const ranges=useMemo(()=>applied.map((group,index)=>group.from||group.to?{from:group.from,to:group.to}:defaults[index]),[applied,defaults]);
  const symbols=useMemo(()=>[...new Set(rows.map(row=>row.trade.symbol))].sort(),[rows]);
  const tags=useMemo(()=>[...new Set(rows.flatMap(row=>row.trade.tags))].sort(),[rows]);
  const {basis,groups}=useMemo(()=>compareReportGroups(rows,applied,ranges,displayBasis),[rows,applied,ranges,displayBasis]);
  const stats=groups.map(group=>summarizeReport(group.rows,basis));
  const streaks=groups.map((group,index)=>stats[index].total===null?{}:reportStreaks(group.rows.map(row=>row[basis])));
  const curves=useMemo(()=>groups.map(group=>reportSeries(groupReport(group.rows,'day',basis),basis)),[groups,basis]);
  const domain=useMemo(()=>{
    let min=0,max=0;
    for(const curve of curves)for(const point of curve)if(point.cumulative!==null){
      min=Math.min(min,point.cumulative);max=Math.max(max,point.cumulative);
    }
    return {min,max:max===min?1:max};
  },[curves]);
  const basisLabel=basis==='net'?'Net':'Gross';
  const excluded=groups.reduce((total,group)=>total+group.unclassified,0);
  function edit(index,key,value){
    setDraft(current=>current.map((group,position)=>position===index?{...group,[key]:value}:group));
    setErrors(current=>current.filter(position=>position!==index));
  }
  function generate(event){
    event.preventDefault();
    const invalid=draft.flatMap(({from,to},index)=>from&&to&&from>to?[index]:[]);
    setErrors(invalid);
    if(!invalid.length)setApplied(draft);
  }
  function reset(){
    const next=defaultComparison();
    setDraft(next);setApplied(next);setErrors([]);
  }
  const metrics=[
    ['Closed records',result=>result.count],['Active exit days',result=>result.days],['Total '+basisLabel.toLowerCase()+' P/L',result=>result.total,'money'],
    ['Win rate',result=>result.winRate,'percent'],['Winning records',result=>result.wins],['Losing records',result=>result.losses],
    ['Flat records',result=>result.flat],['Average winning close',result=>result.averageWin,'money'],
    ['Average losing close',result=>result.averageLoss,'money'],['Average P/L per close',result=>result.average,'money'],
    ['Average daily contracts',result=>result.days?result.contracts/result.days:null],['Recorded fees',result=>result.fees,'money'],
    ['Profit factor',result=>result.profitFactor,'ratio'],['Average holding time',result=>result.averageHold,'time'],
    ['Longest winning streak',(_,index)=>streaks[index].maxWin],
    ['Longest losing streak',(_,index)=>streaks[index].maxLoss],
  ];
  return <>
    <form className="jr-compare-form jr-no-print" onSubmit={generate}>
      <div className="jr-charts">
        {labels.map((label,index)=><ComparisonFields key={label} label={label} group={draft[index]} defaults={defaults[index]}
          symbols={symbols} tags={tags} invalid={errors.includes(index)} onChange={(key,value)=>edit(index,key,value)}/>)}
      </div>
      <div className="jr-compare-actions">
        {draft!==applied&&<small role="status">Generate the report to apply your changes.</small>}
        <button type="button" className="button outline" onClick={reset}>Reset</button>
        <button type="submit" className="button primary">Generate report</button>
      </div>
    </form>
    <section className="jt-panel jr-table-panel" aria-label="Comparison statistics">
      <header><h3>Group statistics</h3><small>{basisLabel} P/L</small></header>
      {displayBasis==='auto'&&basis==='gross'&&<p className="jr-note">Using gross P/L for both groups because some matching records have missing fees.</p>}
      {excluded>0&&<p className="jr-note">{excluded} group matches had unknown net P/L and were left out of outcome filters.</p>}
      <TableScroll className="jr-table-scroll jr-compare-table" label="Group comparison">
        <table><thead><tr><th scope="col">Metric</th>{labels.map((label,index)=><th key={label} scope="col">
          {label}<small>{comparisonScope(applied[index],ranges[index])}</small></th>)}</tr></thead>
          <tbody>{metrics.map(([label,value,format])=><tr key={label}><th scope="row">{label}</th>
            {stats.map((result,index)=><td key={labels[index]}>{metricValue(value(result,index),format)}</td>)}</tr>)}</tbody>
        </table>
      </TableScroll>
    </section>
    <div className="jr-charts">
      {stats.map((result,index)=><OutcomePanel key={labels[index]} result={result} title={labels[index]+' outcomes'}/>)}
      {curves.map((curve,index)=><ChartPanel key={labels[index]} rows={curve} value="cumulative" label={labels[index]} bounds={domain}/>)}
    </div>
  </>;
}

function CalendarReport({month,today,range,rows,calendarRows,result,open,basis,day,onDay,onMonth,onYear,onFullYear,onTrade}){
  const days=useMemo(()=>groupReport(rows,'day',basis),[rows,basis]);
  const curve=useMemo(()=>reportSeries(days,basis),[days,basis]);
  const selected=useMemo(()=>day?rows.filter(row=>row.day===day):[],[rows,day]);
  return <>
    <JournalReportCalendar month={month} today={today} range={range} rows={calendarRows} basis={basis}
      day={day} onDay={onDay} onMonth={onMonth} onYear={onYear} onFullYear={onFullYear}/>
    {day&&<TradeTable rows={selected} basis={basis} onTrade={onTrade}/>}
    <div className="jr-charts jr-charts-lead">
      <ChartPanel rows={curve} value="cumulative" label="Month"/>
      <OutcomePanel result={result} title="Monthly trade outcomes"/>
    </div>
    <ReportStatistics result={result} rows={rows} basis={basis} open={open} days={days}/>
  </>;
}

export default function JournalReports({workspace,nav,onTab,initialBroker}) {
  const today=journalDay(useMinuteClock());
  const saved=workspace.data.journal?.trades||emptyTrades;
  const [broker,setBroker]=useState(Object.hasOwn(sources,initialBroker)?initialBroker:'trades');
  const [view,setView]=useState('performance'),viewNav=useSectionNavigation(view);
  const [period,setPeriod]=useState('ytd'),[customRange,setCustomRange]=useState(null);
  const [month,setMonth]=useState(today.slice(0,7)),[day,setDay]=useState('');
  const [account,setAccount]=useState(''),[symbol,setSymbol]=useState(''),[query,setQuery]=useState(''),[displayBasis,setDisplayBasis]=useState('auto');
  const [comparison,setComparison]=useState(defaultComparison);
  const [ibkr,setIbkr]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
  useEffect(()=>{
    if(broker!=='ibkr')return;
    let alive=true;
    async function read(){
      try{
        const response=await ibkrRequest('/api/journal/ibkr');
        if(alive){setIbkr(response);setError('');}
      }catch{
        if(alive)setError('Synced IBKR option records could not be loaded.');
      }
    }
    const stop=visiblePoll(read,30000);
    return ()=>{alive=false;stop();};
  },[broker,retry]);

  const trades=useMemo(()=>{
    const local=saved.filter(trade=>journalBroker(trade)===broker);
    if(broker!=='ibkr')return local;
    return [...new Map([...local,...(ibkr?.journal?.trades||[])].map(trade=>[trade.id,trade])).values()];
  },[saved,broker,ibkr]);
  const accounts=useMemo(()=>[...new Map(trades.map(trade=>[journalAccountKey(trade),trade])).values()],[trades]);
  const matching=useMemo(()=>trades.filter(trade=>matchesJournalFilters(trade,{account,symbol,query})),[trades,account,symbol,query]);
  const {from,to}=journalPeriodRange(period,today,customRange);
  const range=useMemo(()=>({from,to}),[from,to]);
  const ranged=useMemo(()=>matching.filter(trade=>inRange(trade,range)),[matching,range]);
  const isCalendar=view==='calendar',isCompare=view==='compare',isRecap=view==='recaps';
  const viewTrades=useMemo(()=>isCalendar?ranged.filter(trade=>journalDay(trade.exitAt||trade.entryAt).startsWith(month)):ranged,[isCalendar,ranged,month]);
  const rows=useMemo(()=>reportRows(viewTrades),[viewTrades]);
  const calendarRows=useMemo(()=>isCalendar?reportRows(ranged):emptyTrades,[isCalendar,ranged]);
  const comparisonRows=useMemo(()=>isCompare?reportRows(matching):emptyTrades,[isCompare,matching]);
  const hasMissingFees=(isCalendar?calendarRows:rows).some(row=>row.net===null);
  const basis=displayBasis==='auto'?(hasMissingFees?'gross':'net'):displayBasis;
  const result=useMemo(()=>summarizeReport(rows,basis),[rows,basis]);
  const open=viewTrades.length-rows.length;
  const displayedMonth=journalPeriodRange(month,today);
  const monthScope={from:from&&from>displayedMonth.from?from:displayedMonth.from,to:to&&to<displayedMonth.to?to:displayedMonth.to};
  const basisLabel=basis==='net'?'Net':'Gross';
  const sourceUnavailable=broker==='ibkr'&&!ibkr;
  const selectedAccount=accounts.find(trade=>journalAccountKey(trade)===account);
  const scope=[selectedAccount?.account,symbol,query&&'Search “'+query+'”'].filter(Boolean).join(' · ');

  function selectPeriod(value,dates){
    const next=journalPeriodRange(value,today,dates);
    if(!next)return false;
    if(value==='custom')setCustomRange(dates);
    if(next.to)setMonth(next.to.slice(0,7));
    setPeriod(value);setDay('');
    return true;
  }

  function browseMonth(next){
    if((from&&next<from.slice(0,7))||(to&&next>to.slice(0,7)))selectPeriod(next);
    else {setMonth(next);setDay('');}
  }

  function browseYear(delta){
    const year=String(Number(month.slice(0,4))+delta).padStart(4,'0');
    const yearRange={from:year+'-01-01',to:year+'-12-31'};
    let next=year+month.slice(4);
    if(delta===0||(from&&yearRange.to<from)||(to&&yearRange.from>to))selectPeriod('custom',yearRange);
    else if(from&&next<from.slice(0,7))next=from.slice(0,7);
    else if(to&&next>to.slice(0,7))next=to.slice(0,7);
    setMonth(next);setDay('');
  }

  function selectBroker(next){
    setBroker(next);setAccount('');setSymbol('');setQuery('');setDay('');setError('');setComparison(defaultComparison());
  }

  const openTrade=['trades','ibkr'].includes(broker)?id=>onTab(broker+'/'+encodeURIComponent(id)):undefined;
  return <div className="journal-page jt-page jr-page">
    <PageHeader title="Reports" description="Analyze the trades recorded in your journal."
      actions={<><JournalCenter workspace={workspace}/><button className="button outline jr-no-print" disabled={sourceUnavailable||!(isCompare?comparisonRows.length:isCalendar?calendarRows.length:rows.length)} onClick={()=>window.print()}><Printer size={16}/>Print / save PDF</button></>}/>
    {nav}
    <div className="jr-scope jr-no-print">
      <label className="jr-inline-field">Journal <select aria-label="Report journal" value={broker} onChange={event=>selectBroker(event.target.value)}>
        {Object.entries(sources).filter(([key])=>key!=='other'||broker==='other'||saved.some(trade=>journalBroker(trade)==='other')).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <JournalFilters trades={trades} accounts={accounts} accountKey={journalAccountKey} month={month} period={period} today={today} range={range} customRange={customRange}
        onPeriod={selectPeriod} managed displayBasis={displayBasis} onBasis={setDisplayBasis} account={account} onAccount={setAccount} symbol={symbol} onSymbol={setSymbol}
        query={query} onQuery={setQuery} day={day} onClearDay={()=>setDay('')}/>
    </div>
    <nav className="jr-nav jr-no-print" ref={viewNav} aria-label="Report views">
      {views.map(([key,label])=><button key={key} type="button" aria-current={view===key?'page':undefined} onClick={()=>{if(key!=='calendar')setDay('');setView(key);}}>{label}</button>)}
    </nav>
    <div className="jr-body">
      {error&&broker==='ibkr'&&<div className="jr-source-message"><p role="alert">{error} {ibkr&&'Using the last report read in this session.'}</p>
        <button type="button" className="button outline" onClick={()=>setRetry(value=>value+1)}>Retry IBKR</button></div>}
      {sourceUnavailable&&!error&&<p role="status">Loading IBKR option records…</p>}
      {!sourceUnavailable&&<>
        <div className="jr-heading">
          <h2>{views.find(([key])=>key===view)[1]}</h2>
          <p>{sources[broker]} · USD options{!isCompare&&' · '+basisLabel+' P/L · '+rangeLabel(isCalendar?monthScope:range)} · Skopje dates{scope&&' · '+scope}</p>
        </div>
        {broker==='ibkr'&&ibkr?.message&&<p role="status" className="jr-note">{ibkr.message}</p>}
        {broker==='ibkr'&&!!ibkr?.unmatched?.length&&<p className="jr-note">{ibkr.unmatched.length} unmatched IBKR closing fills are outside the matched records.</p>}
        {broker==='broker'&&<p className="jr-note">This report covers option imports. Trading 212 portfolio executions are available in the Trading 212 journal.</p>}
        {!isCompare&&displayBasis!=='gross'&&hasMissingFees&&<p className="jr-note">
          {basis==='net'?'Net P/L is unavailable where recorded fees are missing.':displayBasis==='auto'?'Showing gross P/L because some selected closes are missing recorded fees.':null}
        </p>}
        {!isCompare&&!isRecap&&<Tiles label="Report totals" items={[
          [basisLabel+' P/L',money(result.total),null,tone(result.total)],['Closed records',count.format(result.count)],
          ['Win rate',metricValue(result.winRate,'percent')],['Active exit days',count.format(result.days)],
        ]}/>}
        {view==='performance'&&<Performance rows={rows} basis={basis} onTrade={openTrade}/>}
        {view==='overview'&&<Overview result={result} rows={rows} basis={basis} open={open}/>}
        {Object.hasOwn(dimensions,view)&&<Breakdown key={view} rows={rows} basis={basis} view={view}/>}
        {view==='outcomes'&&<Outcomes rows={rows} basis={basis} missingFees={result.missingFees}/>}
        {isCompare&&<Compare key={broker} rows={comparisonRows} range={range} displayBasis={displayBasis} applied={comparison} setApplied={setComparison}/>}
        {isRecap&&<JournalRecaps key={broker} rows={rows} range={range} today={today} basis={basis} onTrade={openTrade}
          onDashboard={()=>onTab(broker)}/>}
        {isCalendar&&<CalendarReport month={month} today={today} range={range} rows={rows} calendarRows={calendarRows} result={result}
          open={open} basis={basis} day={day} onDay={setDay} onMonth={browseMonth} onYear={browseYear} onFullYear={()=>browseYear(0)} onTrade={openTrade}/>}
      </>}
    </div>
  </div>;
}
