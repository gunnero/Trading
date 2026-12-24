import {TableScroll} from './TableScroll';
import {lazy,Suspense,useId,useMemo,useRef,useState} from 'react';
import {ArrowDown,ArrowDownRight,ArrowUp,CalendarBlank,CaretDown,CaretLeft,CaretRight,Clock,FileText,Notebook,Play,Plus,SlidersHorizontal,X} from '@phosphor-icons/react';
import {useDisplayTime} from './DisplayTime';
import {duration,journalDay,journalDateInRange,JOURNAL_PERIOD_OPTIONS,journalDrawdown,localStamp,money,tradeResult} from './data/journal.mjs';
import {journalScore} from './data/journal-score.mjs';

const Curve=lazy(()=>import('./JournalCurve'));
const Score=lazy(()=>import('./JournalScore'));
const InsightChart=lazy(()=>import('./JournalInsightChart'));
const monthFormat=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
const shortDate=new Intl.DateTimeFormat('en-US',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const dollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:2});
const premium=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4});
const color=value=>value>0?'green':value<0?'red':'';
const amount=value=>value==null?'—':dollars.format(value);
const signed=value=>value>0?'+'+amount(value):amount(value);
const percent=value=>value===null?'—':value.toFixed(1)+'%';
const monthDate=month=>new Date(month+'-01T00:00:00Z');
function moveMonth(month,delta){
  const date=monthDate(month);
  date.setUTCMonth(date.getUTCMonth()+delta);
  return date.toISOString().slice(0,7);
}

function placeFilterPanel(panel,trigger){
  const box=trigger.getBoundingClientRect();
  const spaceBelow=window.innerHeight-box.bottom-12;
  panel.style.setProperty('--jt-menu-left',box.left+'px');
  const above=spaceBelow<260&&box.top-12>spaceBelow;
  panel.style.setProperty('--jt-menu-top',above?'auto':box.bottom+6+'px');
  panel.style.setProperty('--jt-menu-bottom',above?window.innerHeight-box.top+6+'px':'auto');
  panel.style.setProperty('--jt-menu-space',(above?box.top-12:spaceBelow)+'px');
}

export function JournalFilters({trades=[],accounts,accountKey,filterMonths=[],filterSymbols=[],month,period,today,range,customRange,onPeriod,account,onAccount,symbol,onSymbol,query,onQuery,day,onClearDay,managed,displayBasis,onBasis}){
  const dateId=useId(),filterId=useId();
  const datePanel=useRef(null),filterPanel=useRef(null),dateTrigger=useRef(null);
  const [editing,setEditing]=useState('');
  const [draft,setDraft]=useState({from:'',to:''});
  const [dateError,setDateError]=useState('');
  const months=new Set([month,today.slice(0,7),...filterMonths]);
  const symbols=new Set(filterSymbols);
  for(const trade of trades){
    months.add(journalDay(trade.exitAt||trade.entryAt).slice(0,7));
    symbols.add(trade.symbol);
  }
  const allLabel=managed?'All saved dates':'All time';
  const dateLabel=range.from?shortDate.formatRange(new Date(range.from+'T00:00:00Z'),new Date(range.to+'T00:00:00Z')):allLabel;
  const filterCount=Number(Boolean(symbol))+Number(Boolean(query));

  function openDates(event){
    if(datePanel.current.matches(':popover-open'))return;
    placeFilterPanel(datePanel.current,event.currentTarget.parentElement);
    setEditing('');
    setDateError('');
    setDraft(customRange||{from:range.from||today.slice(0,4)+'-01-01',to:range.to||today});
  }
  function commitPeriod(value,dates){
    if(!onPeriod(value,dates))return false;
    datePanel.current.hidePopover();
    dateTrigger.current.focus({preventScroll:true});
    return true;
  }
  function selectPeriod(value){
    setDateError('');
    if(value==='custom'||value==='choose')setEditing(value);
    else commitPeriod(value);
  }
  function applyDates(event){
    event.preventDefault();
    if(!commitPeriod('custom',draft))setDateError('Choose valid dates with From on or before To.');
  }
  function editDate(key,value){setDraft(current=>({...current,[key]:value}));setDateError('');}
  const shownPeriod=editing||period;
  return <div className="jt-filters journal-filters" role="group" aria-label="Journal filters">
    {onBasis&&<label className="jt-filter jt-filter-basis">
      <select aria-label="P/L view" value={displayBasis} onChange={e=>onBasis(e.target.value)}>
        <option value="auto">USD · Auto</option><option value="net">USD · Net</option><option value="gross">USD · Gross</option>
      </select><CaretDown className="jt-filter-caret" aria-hidden="true"/>
    </label>}
    <button className="jt-filter-button" type="button" popoverTarget={filterId} aria-label={filterCount?'Filters ('+filterCount+' active)':'Filters'} onClick={event=>placeFilterPanel(filterPanel.current,event.currentTarget)}>
      <SlidersHorizontal aria-hidden="true"/>Filters{filterCount>0&&<span className="jt-filter-count" aria-hidden="true">{filterCount}</span>}<CaretDown aria-hidden="true"/>
    </button>
    <div className="jt-filter-dates">
      <button ref={dateTrigger} className="jt-filter-button" type="button" popoverTarget={dateId} aria-label={'Date range, '+dateLabel} onClick={openDates}>
        <CalendarBlank aria-hidden="true"/><span>{dateLabel}</span><CaretDown aria-hidden="true"/>
      </button>
      {range.from&&<button className="jt-filter-reset" type="button" aria-label="Clear journal date range" title={allLabel}
        onClick={()=>{onPeriod('all');dateTrigger.current.focus({preventScroll:true});}}><X aria-hidden="true"/></button>}
    </div>
    {onAccount&&<label className="jt-filter jt-filter-account">
      <select aria-label="Trading account" value={account} onChange={e=>onAccount(e.target.value)}>
        <option value="">All accounts</option>{accounts.map(t=><option key={accountKey(t)} value={accountKey(t)}>{t.firm} · {t.account}</option>)}
      </select><CaretDown className="jt-filter-caret" aria-hidden="true"/>
    </label>}
    {day&&<button className="text-button jt-filter-day" aria-label={'Clear selected day '+day} onClick={onClearDay}>{day}<X size={14}/></button>}

    <div className="jt-filter-panel" id={filterId} popover="auto" ref={filterPanel} aria-label="Trade filters">
      <label>Symbol<select aria-label="Symbol" value={symbol} onChange={e=>onSymbol(e.target.value)}>
        <option value="">All symbols</option>{[...symbols].sort().map(value=><option key={value}>{value}</option>)}
      </select></label>
      {onQuery&&<label>Search<input aria-label="Search" type="search" placeholder="Symbol or review tag" value={query} onChange={e=>onQuery(e.target.value)}/></label>}
      {filterCount>0&&<button className="text-button" type="button" onClick={()=>{onSymbol('');onQuery?.('');}}>Clear filters</button>}
    </div>
    <div className="jt-filter-panel jt-date-panel" id={dateId} popover="auto" ref={datePanel} aria-label="Journal date range">
      <div className="jt-date-presets" role="group" aria-label="Date presets">
        {[['all',allLabel],...JOURNAL_PERIOD_OPTIONS,['custom','Custom range…'],['choose','Choose month…']].map(([value,label])=><button
          key={value} type="button" aria-pressed={shownPeriod===value} onClick={()=>selectPeriod(value)}>{label}</button>)}
      </div>
      {shownPeriod==='choose'&&<div className="jt-date-range">
        <label>Saved month<select aria-label="Saved month" value="" onChange={e=>commitPeriod(e.target.value)}>
          <option value="" disabled>Select month</option>
          {[...months].sort().reverse().map(value=><option key={value} value={value}>{monthFormat.format(monthDate(value))}</option>)}
        </select></label>
        <label>Choose journal month<input type="month" defaultValue={month} onChange={e=>commitPeriod(e.target.value)}/></label>
      </div>}
      {shownPeriod==='custom'&&<form className="jt-date-range" aria-label="Custom journal range" onSubmit={applyDates}>
        <label>From<input type="date" value={draft.from} onChange={e=>editDate('from',e.target.value)} aria-invalid={!!dateError} required/></label>
        <label>To<input type="date" value={draft.to} onChange={e=>editDate('to',e.target.value)} aria-invalid={!!dateError} required/></label>
        <button className="button primary">Apply dates</button>
        {dateError&&<p role="alert" className="amber">{dateError}</p>}
      </form>}
      <small>Inclusive dates · Europe/Skopje</small>
    </div>
  </div>;
}

export function OutcomeBar({win,flat,loss}){
  const outcomes=[['Won',win,'win'],['Flat',flat,'flat'],['Lost',loss,'loss']];
  return <div className="jt-outcomes">
    <div className="jt-outcome-bar" aria-hidden="true">{outcomes.filter(([,count])=>count>0).map(([label,count,tone])=><span key={label} className={tone} style={{flexGrow:count}}/>)}</div>
    <small>{outcomes.map(([label,count,tone])=><span key={label} className={tone}>{label} {count}</span>)}</small>
  </div>;
}

export function JournalSummary({stats,managed}){
  const missing=stats.missingFees;
  const ratio=stats.averageWin!==null&&stats.averageLoss!==null?stats.averageWin/Math.abs(stats.averageLoss):null;
  return <>
    <dl className="jt-metrics journal-stats">
      <div className="jt-metric-lead"><dt>{managed?'Recorded net P/L':'Net P/L'}</dt><dd className={color(stats.net)}>{signed(stats.net)}</dd><dd className="jt-metric-detail"><span>Gross <b className={color(stats.gross)}>{stats.closed?signed(stats.gross):'—'}</b></span><span>Fees <b>{amount(stats.fees)}</b></span></dd></div>
      <div><dt>Trade win rate · gross</dt><dd>{percent(stats.winRate)}</dd><dd className="jt-metric-detail"><OutcomeBar win={stats.wins} flat={stats.breakeven} loss={stats.losses}/></dd></div>
      <div><dt>Profit factor · gross</dt><dd>{stats.profitFactor?.toFixed(2)??'—'}</dd><dd className="jt-metric-detail">{stats.closed} {managed?'closed records':'closed trades'}</dd></div>
      <div><dt>Day win rate · gross</dt><dd>{percent(stats.dayWinRate)}</dd><dd className="jt-metric-detail"><OutcomeBar win={stats.winningDays} flat={stats.flatDays} loss={stats.losingDays}/></dd></div>
      <div><dt>Average win / loss · gross</dt><dd>{ratio?.toFixed(2)??'—'}</dd><dd className="jt-metric-detail"><b className="green">{signed(stats.averageWin)}</b><b className="red">{signed(stats.averageLoss)}</b></dd></div>
    </dl>
    {missing>0&&<p className="jt-fee-note">Net P/L unavailable · fees missing on {missing} closed {missing===1?'trade':'trades'}.</p>}
  </>;
}

export function JournalCalendar({month,onMonth,stats,selected,onSelect,range,limitMonths,basis,formatValue=signed,currency='USD'}){
  const first=monthDate(month),offset=(first.getUTCDay()+6)%7;
  const previous=moveMonth(month,-1),next=moveMonth(month,1);
  const end=monthDate(month);
  end.setUTCMonth(end.getUTCMonth()+1,0);
  const last=end.getUTCDate();
  const cells=Math.ceil((offset+last)/7)*7,byDate=new Map(stats.series.map(d=>[d.date,d]));
  return <section className="jt-panel jt-calendar">
    <header><div className="jt-calendar-title"><h3>{monthFormat.format(first)} P/L calendar</h3>{stats.closed>0&&<small>{formatValue(stats[basis])} · {stats.series.length} active {stats.series.length===1?'day':'days'}</small>}</div><div>
      <button className="icon-button" aria-label="Previous journal month" disabled={month==='0000-01'||limitMonths&&!!range.from&&previous<range.from.slice(0,7)} onClick={()=>onMonth(previous)}><CaretLeft/></button>
      <button className="icon-button" aria-label="Next journal month" disabled={month==='9999-12'||limitMonths&&!!range.to&&next>range.to.slice(0,7)} onClick={()=>onMonth(next)}><CaretRight/></button>
    </div></header>
    <div className="jt-days">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><span key={d} className="jt-weekday">{d}</span>)}
      {Array.from({length:cells},(_,i)=>{
        const n=i-offset+1;
        if(n<1||n>last)return <span key={i} className="jt-pad" aria-hidden="true"/>;
        const date=month+'-'+String(n).padStart(2,'0'),day=byDate.get(date),value=day?.[basis];
        const inRange=journalDateInRange(date,range);
        return <button key={i} className={day?`jt-session-day ${color(value)}`:undefined} aria-pressed={selected===date} disabled={!inRange} onClick={()=>onSelect(selected===date?'':date)}
          aria-label={!day?n+' – '+monthFormat.format(first)+', '+(inRange?'no closed trades':'outside selected range'):date+', '+(value===null?'net P/L unavailable':(basis==='reported'?formatValue(value):money(value))+' '+basis)+', '+day.count+(basis==='reported'?' closes':' trades')}>
          <span>{n}</span><strong className={color(value)}>{value==null?'–':formatValue(value)}</strong>
          {day&&<small>{day.count} {day.count===1?'close':'closes'}</small>}
        </button>;
      })}
    </div><small>{basis==='reported'?`Reported P/L · ${currency}`:basis==='net'?'Net P/L':'Gross P/L'} · Skopje exit date</small>
  </section>;
}

function RecentJournalTrades({trades,basis,onOpen,onViewTrades}){
  const [view,setView]=useState('closed');
  const {clockDate,clockTime}=useDisplayTime();
  const closed=view==='closed';
  const rows=useMemo(()=>trades.filter(t=>Boolean(t.exitAt)===closed).sort((a,b)=>(b.exitAt||b.entryAt).localeCompare(a.exitAt||a.entryAt)).slice(0,5),[trades,closed]);
  return <section className="jt-panel jt-activity" aria-label="Journal activity">
    <header><div className="jt-activity-tabs" role="group" aria-label="Trade activity">
      <button type="button" aria-pressed={closed} onClick={()=>setView('closed')}>Recent trades</button>
      <button type="button" aria-pressed={!closed} onClick={()=>setView('open')}>Open records</button>
    </div></header>
    {rows.length?<ul>{rows.map(t=>{
      const stamp=t.exitAt||t.entryAt,amount=t.exitAt?tradeResult(t)[basis]:t.entryPrice;
      return <li key={t.id}><button type="button" onClick={()=>onOpen(t,'details')}>
        <span><b>{t.symbol}</b> {t.strike} {t.optionType==='CALL'?'Call':'Put'}<small>{t.position==='short'?'Short':'Long'} · {t.quantity} {t.quantity===1?'contract':'contracts'}</small></span>
        <span className="jt-activity-value"><strong className={closed?color(amount):''}>{closed?signed(amount):premium.format(t.entryPrice)}</strong><small>{clockDate(stamp)} {clockTime(stamp)}</small></span>
      </button></li>;
    })}</ul>:<p className="jt-chart-empty">{closed?'No closed records in this selection.':'No open records in this selection.'}</p>}
    <footer><small>{closed?`${basis==='net'?'Net':'Gross'} P/L · USD`:'Entry premium · USD'}</small><button type="button" className="text-button" onClick={onViewTrades}>View trade list <ArrowDownRight size={13}/></button></footer>
  </section>;
}

export function InsightPanel({title,kind,points,basis,caption,value,missingNet,formatValue=signed,currency='USD'}){
  return <section className={`jt-panel jt-insight jt-${kind}`}>
    <header><h3>{title}</h3>{value!==undefined&&<strong className={'jt-total '+color(value)}>{formatValue(value)}</strong>}</header>
    {points.length?<Suspense fallback={<div className="jt-chart-empty">Loading chart…</div>}><InsightChart kind={kind} points={points} basis={basis} label={title} currency={currency}/></Suspense>:<div className="jt-chart-empty">{missingNet?'Net P/L requires recorded fees for all selected closes.':'No closed records in this selection.'}</div>}
    <small>{caption}</small>
  </section>;
}

export function JournalAnalysis({stats,trades,calendarStats,month,onMonth,day,onDay,range,limitMonths,managed,onOpen,onViewTrades,displayBasis}){
  const basis=displayBasis==='auto'?(stats.missingFees?'gross':'net'):displayBasis;
  const missingNet=basis==='net'&&stats.missingFees>0;
  const score=useMemo(()=>journalScore(trades,stats),[trades,stats]);
  const firstExit=stats.series[0]?.date,lastExit=stats.series.at(-1)?.date;
  const daily=useMemo(()=>missingNet?[]:stats.series.map(date=>({x:date.date,y:date[basis]})),[stats.series,basis,missingNet]);
  const drawdown=useMemo(()=>!missingNet&&stats.exits.length?[{x:'Start',y:0},...journalDrawdown(stats.exits,basis)]:[],[stats.exits,basis,missingNet]);
  const [entries,holds]=useMemo(()=>{
    const entries=[],holds=[];
    if(missingNet)return [entries,holds];
    for(const trade of trades){
      if(!trade.exitAt)continue;
      const result=tradeResult(trade),stamp=localStamp(trade.entryAt),time=stamp.slice(11,16);
      const contract=`${trade.symbol} ${trade.strike} ${trade.optionType==='CALL'?'Call':'Put'}`;
      entries.push({x:Number(time.slice(0,2))*60+Number(time.slice(3)),y:result[basis],name:`${contract} · ${stamp.replace('T',' ')} Skopje`});
      holds.push({x:result.seconds,y:result[basis],name:`${contract} · held ${duration(result.seconds)}`});
    }
    return [entries,holds];
  },[trades,basis,missingNet]);
  const basisLabel=`${basis==='net'?'Net':'Gross'} P/L · USD`;
  return <div className="jt-analysis">
    <Suspense fallback={<div className="jt-panel jt-score">Loading DESK Score…</div>}><Score result={score}/></Suspense>
    <section className="jt-panel jt-curve"><header><h3>{managed?'Cumulative recorded option P/L':`Cumulative ${basis==='net'?'realized':'gross'} P/L`}</h3>
      {stats.closed>0&&!missingNet&&<strong className={'jt-total '+color(stats[basis])}>{signed(stats[basis])}</strong>}
    </header>
      {missingNet?<div className="jt-chart-empty">Net P/L requires recorded fees for all selected closes.</div>:stats.series.length?<Suspense fallback={<div className="jt-chart-empty">Loading chart…</div>}><Curve series={stats.exits} basis={basis}/></Suspense>:
        <div className="jt-chart-empty"><Notebook size={26}/><strong>No closed trades in this period</strong><span>Realized P/L appears when a trade has an exit.</span></div>}
      <small>{basis==='net'?'After recorded fees':'Before fees'} · USD · {managed&&firstExit?`exits ${firstExit}${lastExit!==firstExit?` – ${lastExit}`:''} (Skopje)`:'recorded exits'}</small>
    </section>
    <InsightPanel missingNet={missingNet} title="Drawdown" kind="drawdown" points={drawdown} basis={basis} value={drawdown.length?drawdown.reduce((lowest,point)=>Math.min(lowest,point.y),0):undefined} caption={`${basisLabel} · from the highest cumulative result in this range`}/>
    <InsightPanel missingNet={missingNet} title="Daily P/L" kind="daily" points={daily} basis={basis} caption={`${basisLabel} · Skopje exit dates`}/>
    <RecentJournalTrades trades={trades} basis={basis} onOpen={onOpen} onViewTrades={onViewTrades}/>
    <JournalCalendar month={month} onMonth={onMonth} stats={calendarStats} selected={day} onSelect={onDay} range={range} limitMonths={limitMonths} basis={basis}/>
    <InsightPanel missingNet={missingNet} title="P/L by entry time" kind="entry" points={entries} basis={basis} caption={`${basisLabel} · Skopje entry time`}/>
    <InsightPanel missingNet={missingNet} title="P/L by holding time" kind="duration" points={holds} basis={basis} caption={`${basisLabel} · elapsed time from entry to exit`}/>
  </div>;
}

export function JournalResults({trades,stats,hasTrades,onOpen,onAdd,addLabel,managed,resultsRef}){
  const {zoneLabel,formatLabel,journalStamp,clockDate,clockTime}=useDisplayTime(),[ascending,setAscending]=useState(false);
  const rows=[...trades].sort((a,b)=>(ascending?1:-1)*(a.exitAt||a.entryAt).localeCompare(b.exitAt||b.entryAt));
  const sortButton=<button onClick={()=>setAscending(!ascending)}>Date {ascending?<ArrowUp/>:<ArrowDown/>}</button>;
  return <section className="jt-results journal-trades" ref={resultsRef} tabIndex={-1} aria-label="Trade list"><header><h2>Trades</h2>
    {rows.length>1&&<span className="jt-mobile-sort">{sortButton}</span>}<small>{managed?'IBKR journal':'Manual journal'} · USD · {zoneLabel} / {formatLabel}</small></header>
    {rows.length?<TableScroll className="jt-table-wrap" cardLayout label="Trade list navigation" resetOn={ascending}><table aria-label="Trade records"><thead><tr>
      <th scope="col" aria-label="Date" aria-sort={ascending?'ascending':'descending'}>{sortButton}</th>
      {['Account','Contract','Side','Qty','Entry','Exit','Net P/L'].map(label=><th scope="col" key={label}>{label}</th>)}<th scope="col"><span className="sr-only">Actions</span></th>
    </tr></thead><tbody>{rows.map(t=>{
      const result=tradeResult(t),call=t.optionType==='CALL'?'Call':'Put',buy=t.position==='long';
      return <tr key={t.id}>
        <td data-label="Date"><time dateTime={t.exitAt||t.entryAt} title={(t.exitAt?'Exit':'Entry')+' · '+journalStamp(t.exitAt||t.entryAt)}>{clockDate(t.exitAt||t.entryAt)} {clockTime(t.exitAt||t.entryAt)}</time>{!t.exitAt&&<small>Open</small>}</td>
        <td data-label="Account" title={t.firm+' · '+t.account}>{t.account}</td>
        <td data-label="Contract"><button className="jt-contract" aria-label={t.symbol+' '+t.strike+' '+call} onClick={()=>onOpen(t,'chart')}>
          <b>{t.symbol}</b><span>{call}</span><span>{shortDate.format(new Date(t.expiration+'T00:00:00Z'))}</span><span>{t.strike}</span>
        </button></td>
        <td data-label="Opening side"><span className={'jt-side '+(buy?'jt-buy':'jt-sell')} title={buy?'Buy to open':'Sell to open'}>{buy?'Buy':'Sell'}</span></td>
        <td data-label="Qty">{t.quantity}</td><td data-label="Entry">{premium.format(t.entryPrice)}</td>
        <td data-label="Exit">{t.exitPrice===null?'—':premium.format(t.exitPrice)}</td>
        <td data-label="Net P/L" title={t.exitAt?'Gross P/L '+money(result.gross)+' · fees '+money(t.fees):'Open position'}><b className={color(result.net)}>{signed(result.net)}</b></td>
        <td className="jt-row-actions"><button onClick={()=>onOpen(t,'chart')}><Play/>Replay</button><button onClick={()=>onOpen(t,'details')}><FileText/>Notes</button></td>
      </tr>;
    })}</tbody></table></TableScroll>:<div className="jt-empty"><Clock/><strong>{hasTrades?'No trades match these filters.':'No trades recorded yet.'}</strong>
      <button className="text-button" onClick={onAdd}><Plus size={15}/>{addLabel||(hasTrades?'Add a trade':'Add your first trade')}</button></div>}
    {rows.length>0&&<details className="jt-additional"><summary>Trade statistics</summary><p>{stats.wins} gross wins · {stats.losses} losses · {stats.breakeven} flat · {stats.open} open</p>
      <p>Gross profit factor {stats.profitFactor===null?'—':stats.profitFactor.toFixed(2)} · Average hold {duration(stats.averageHold)}</p></details>}
  </section>;
}
