import {lazy,Suspense,useEffect,useId,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,CheckCircle,Flag,NotePencil,Printer,X} from '@phosphor-icons/react';
import {duration,journalStats,money,optionPremium,REVIEW_ITEMS} from './data/journal.mjs';
import {reportDayLabel} from './data/journal-reports.mjs';
import {journalRecaps,recapEntryTiming,recapInsights} from './data/journal-recaps.mjs';
import {journalScore} from './data/journal-score.mjs';
import './journal-recaps.css';

const Chart=lazy(()=>import('./JournalReportChart'));
const Score=lazy(()=>import('./JournalScore'));
const formatCount=new Intl.NumberFormat('en-US');
const labels={weekly:'Weekly recap',monthly:'Monthly recap',import:'Import analysis'};
const filters=[['all','All'],['import','Import analysis'],['monthly','Monthly'],['weekly','Weekly']];
const chapters=[['timing','Weekday & entry time'],['performance','Performance'],['patterns','Patterns'],['score','DESK Score'],
  ['loss','Largest loss'],['loss2','Second-largest loss'],['win','Largest win'],['win2','Second-largest win'],['review','Review notes']];
const performanceTabs=[['essentials','Essentials'],['advanced','Advanced stats'],['graphs','Graphs']];
const cumulative={key:'cumulative',format:'money',chart:'line'};
const weekdayPnl={key:'total',format:'money',chart:'bar'};
const closeLabel=n=>formatCount.format(n)+(n===1?' close':' closes');
const outcomeLabel=({wins,losses,flat})=>[
  wins+(wins===1?' win':' wins'),losses+(losses===1?' loss':' losses'),flat?flat+' flat':null,
].filter(Boolean).join(' · ');
const positive=value=>value>0?'green':value<0?'red':'';
const percent=value=>value===null?'—':value.toFixed(1)+'%';
const ratio=value=>value===null?'—':value.toFixed(2)+'×';
const dates=({from,to})=>from===to?reportDayLabel(from):reportDayLabel(from)+' – '+reportDayLabel(to);
const evidenceLabels={win:'See largest win',loss:'See largest loss',review:'See review notes and checks',patterns:'See saved trade tags'};

function Values({items,label}){
  return <dl className="jrr-values" aria-label={label}>
    {items.map(([title,value,color])=><div key={title}><dt>{title}</dt><dd className={color}>{value}</dd></div>)}
  </dl>;
}

function RecapChart({label,rows,metric}){
  return <section className="jt-panel jrr-panel">
    <header><h4>{label}</h4></header>
    {rows.some(row=>row[metric.key]!==null)
      ?<Suspense fallback={<div className="jt-chart-empty">Loading chart…</div>}><Chart label={label} rows={rows} metric={metric}/></Suspense>
      :<p className="jrr-empty">No recorded P/L values for this chart.</p>}
  </section>;
}

function InsightCard({title,items,empty,onSection,tone,Icon}){
  return <section className={'jt-panel jrr-insight-card '+tone}>
    <header><h5><Icon size={17} aria-hidden="true"/>{title}</h5></header>
    {items.length?<ul>{items.map(item=><li key={item.title}>
      <strong>{item.title}</strong><p>{item.text}</p>
      {item.section&&<button className="text-button jr-no-print" onClick={()=>onSection(item.section)}>
        {evidenceLabels[item.section]} <ArrowRight size={13}/>
      </button>}
    </li>)}</ul>:<p>{empty}</p>}
  </section>;
}

function Takeaways({takeaways,onSection}){
  const {strengths,review,next}=takeaways;
  return <div className="jrr-takeaways jr-charts" role="region" aria-label="Recap takeaways">
    <InsightCard title="What went well" items={strengths} Icon={CheckCircle} tone="jrr-strength"
      empty="No profitable closes with known P/L or confirmed entry checks were recorded." onSection={onSection}/>
    <InsightCard title="What to improve" items={review} Icon={Flag} tone="jrr-improve"
      empty="No missed checks or losing closes were found in the available records." onSection={onSection}/>
    <section className="jt-panel jrr-next">
      <div><h5>Next review action</h5><p>{next.text}</p></div>
      <button className="text-button jr-no-print" onClick={()=>onSection(next.section)}>Open related evidence <ArrowRight size={13}/></button>
    </section>
  </div>;
}

function WeekdayTiming({rows,basis}){
  const timing=useMemo(()=>recapEntryTiming(rows,basis),[rows,basis]);
  const [selected,setSelected]=useState(null);
  const day=timing.find(item=>item.label===selected)||timing.find(item=>item.count);
  const ranked=timing.filter(item=>item.total!==null).sort((a,b)=>b.total-a.total);
  const [highest]=ranked,lowest=ranked.at(-1);
  return <>
    <div className="jrr-timing">
      <section className="jt-panel jrr-panel">
        <header><h4>By entry weekday</h4><small>Skopje time</small></header>
        <div className="jrr-weekdays" role="group" aria-label="Entry weekday">
          {timing.map(item=><button key={item.label} type="button" disabled={!item.count} aria-pressed={day?.label===item.label}
            onClick={()=>setSelected(item.label)}>
            <strong>{item.label}</strong>
            <span className={positive(item.total)}>{money(item.total)}</span>
            <small>{item.wins===null?closeLabel(item.count):outcomeLabel(item)}</small>
          </button>)}
        </div>
      </section>
      {day&&<div className="jrr-timing-detail">
        <RecapChart label={day.label+' entry-time P/L'} rows={day.times} metric={weekdayPnl}/>
        <p className="jr-note">15-minute entry windows · {closeLabel(day.count)} · {basis==='net'?'Net':'Gross'} P/L</p>
        <details className="jrr-more">
          <summary>View entry-time results</summary>
          <dl className="jrr-checks jrr-buckets">{day.times.map(bucket=><div key={bucket.label}>
            <dt>{bucket.label}</dt><dd>{closeLabel(bucket.count)}</dd><dd className={positive(bucket.total)}>{money(bucket.total)}</dd>
          </div>)}</dl>
        </details>
      </div>}
    </div>
    {ranked.length>1&&highest.total!==lowest.total&&<p className="jrr-finding">
      {highest.label} had the highest recorded entry-day total at {money(highest.total)} ({closeLabel(highest.count)}).
      {' '}{lowest.label} had the lowest at {money(lowest.total)} ({closeLabel(lowest.count)}).
      {' '}Select a day to compare its entry windows.
    </p>}
  </>;
}

function Performance({insights,basis,onSection}){
  const [tab,setTab]=useState('essentials');
  const {summary,curve,drawdown}=insights;
  const finding=summary.total!==null&&summary.total<0&&summary.winRate>50
    ? 'Winning closes outnumbered losing closes, and total P/L was negative.'
    : summary.missingFees&&basis==='net'
      ? 'Some closes are missing recorded fees. Net performance totals and outcome rates are unavailable for this recap.' : '';
  return <>
    <Takeaways takeaways={insights.takeaways} onSection={onSection}/>
    <div className="jrr-steps jr-no-print" role="group" aria-label="Performance detail">
      {performanceTabs.map(([id,label])=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}
    </div>
    {tab==='essentials'&&<Values label="Recap performance" items={[
      [basis==='net'?'Net P/L':'Gross P/L',money(summary.total),positive(summary.total)],
      ['Win rate',percent(summary.winRate)],['Profit factor',ratio(summary.profitFactor)],
      ['Average win / loss',ratio(summary.payoff)],['Max drawdown at day close',money(drawdown),positive(drawdown)],
      ['Active exit days',formatCount.format(summary.days)],
    ]}/>}
    {finding&&<p className="jrr-finding">{finding}</p>}
    {tab==='advanced'&&
      <Values label="Additional performance stats" items={[
        ['Winning closes',summary.wins??'—'],['Losing closes',summary.losses??'—'],['Flat closes',summary.flat??'—'],
        ['Average P/L per close',money(summary.average),positive(summary.average)],['Average holding time',duration(summary.averageHold)],
        ['Matched contracts',formatCount.format(summary.contracts)],['Recorded fees',money(summary.fees)],
      ]}/>}
    {tab==='graphs'&&<RecapChart label="Daily cumulative P/L" rows={curve} metric={cumulative}/>}
  </>;
}

function Patterns({insights}){
  const {ranked,weekdays,summary,tags,patterns}=insights;
  const best=ranked[0],worst=ranked.at(-1);
  return <>
    <section className="jt-panel jrr-panel">
      <header><h4>Recorded patterns</h4><small>{closeLabel(summary.count)}</small></header>
      {patterns.length?<ul className="jrr-patterns">{patterns.map(pattern=><li key={pattern.label} data-tone={pattern.tone}>
        <div><strong>{pattern.label}</strong><p className="jr-note">{pattern.description}</p></div>
        <strong>{percent(100*pattern.count/summary.count)} <small>{closeLabel(pattern.count)}</small></strong>
        <progress value={pattern.count} max={summary.count} aria-label={pattern.label+' share'}/>
      </li>)}</ul>:<p className="jrr-empty">No entry evidence or above-median records in this recap.</p>}
    </section>
    {patterns.length>0&&<p className="jrr-finding">{insights.takeaways.next.text}</p>}
    {ranked.length>1&&best.total!==worst.total&&<Values label="Weekday highlights" items={[
      ['Highest weekday total',best.label+' · '+money(best.total),positive(best.total)],
      ['Lowest weekday total',worst.label+' · '+money(worst.total),positive(worst.total)],
    ]}/>}
    {weekdays.some(row=>row.total===null)&&<p className="jr-note">Weekday totals with missing fees are excluded from the ranking.</p>}
    <div className="jr-charts jr-charts-lead">
      <RecapChart label="P/L by exit weekday" rows={weekdays} metric={weekdayPnl}/>
      <section className="jt-panel jrr-panel">
        <header><h4>Saved trade tags</h4></header>
        {tags.length?<ul className="jrr-tags">{tags.map(([tag,used])=><li key={tag}>
          <div><strong>{tag}</strong><span>{used} / {summary.count}</span></div>
          <progress value={used} max={summary.count} aria-label={tag+' records'}/>
        </li>)}</ul>:<p className="jrr-empty">No tags saved for these closes.</p>}
      </section>
    </div>
  </>;
}

function StandoutTrade({row,kind,basis,onTrade,missingFees,insights}){
  if(!row)return <p className="jrr-empty">{missingFees&&basis==='net'
    ?'No matching close with known net P/L for this section.'
    :kind==='win'?'No profitable closes in this recap.':'No losing closes in this recap.'}</p>;
  const {trade,day,seconds}=row;
  const result=insights.summary;
  const realizedR=trade.risk===null?null:row[basis]/trade.risk;
  const passed=REVIEW_ITEMS.filter(([key])=>trade.review?.[key]===true);
  const missed=REVIEW_ITEMS.filter(([key])=>trade.review?.[key]===false);
  const feeFinding=row.gross>0&&row.net!==null&&row.net<=0
    ?'Recorded fees used up this close’s gross gain.'
    :trade.fees!==null&&trade.fees<0
      ?'Recorded fee credits improved net P/L by '+money(-trade.fees)+'.'
      :null;
  const next=missed.length?'Check your journal notes for what prompted the entry before the missed checks were confirmed.'
    :kind.startsWith('win')
      ?'Record the evidence that confirmed this entry and what prompted your exit.'
      :'Record what prompted your exit and compare the holding time with the recap median.';
  const comparison=[
    ['Holding time',duration(seconds),duration(insights.medianHold)],
    ['Matched contracts',formatCount.format(trade.quantity),formatCount.format(insights.medianSize)],
  ];
  const attribution=[
    {label:'Gross P/L',total:row.gross},
    {label:'Fee impact',total:trade.fees===null?null:-trade.fees},
    {label:'Net P/L',total:row.net},
  ];
  return <div className="jr-charts jrr-trade-review">
    <section className="jt-panel jrr-panel">
      <header><h4>{trade.symbol} {trade.strike} {trade.optionType==='CALL'?'Call':'Put'}</h4>
        <strong className={positive(row[basis])}>{money(row[basis])} {basis}</strong>
      </header>
      <p className="jr-note">{reportDayLabel(day)} · {trade.account}</p>
      {missingFees>0&&basis==='net'&&<p className="jr-note">Ranked among closes with known net P/L.</p>}
      <Values label="Trade details" items={[
        ['Side',trade.position==='short'?'Short':'Long'],['Matched contracts',formatCount.format(trade.quantity)],
        ['Entry premium',optionPremium(trade.entryPrice)],['Exit premium',optionPremium(trade.exitPrice)],
        ['Holding time',duration(seconds)],['Recorded fees',money(trade.fees)],
        ['Gross P/L',money(row.gross),positive(row.gross)],['Net P/L',money(row.net),positive(row.net)],
        [basis==='net'?'Net R':'Gross R',realizedR===null?'—':realizedR.toFixed(2)+'R'],
      ]}/>
      {trade.notes?.trim()&&<p className="jrr-note-text">{trade.notes}</p>}
      {onTrade&&<button className="text-button jr-no-print jrr-open-trade" onClick={()=>onTrade(trade.id)}>Open trade replay <ArrowRight size={14}/></button>}
    </section>
    <section className="jt-panel jrr-panel">
      <header><h4>Trade insights</h4></header>
      <p className="jr-note">Compared with the median across {closeLabel(result.count)}.</p>
      <dl className="jrr-checks jrr-buckets">{comparison.map(([label,actual,typical])=><div key={label}>
        <dt>{label}</dt><dd>{actual} <small className="jr-note">vs {typical}</small></dd>
      </div>)}</dl>
      <dl className="jrr-checks jrr-buckets">
        {passed.length>0&&<div><dt>Confirmed entry checks</dt><dd>{passed.map(([,label])=>label).join(' · ')}</dd></div>}
        {missed.length>0&&<div><dt>Missed entry checks</dt><dd>{missed.map(([,label])=>label).join(' · ')}</dd></div>}
      </dl>
      {passed.length===0&&missed.length===0&&<p className="jr-note">No entry checks were saved for this close.</p>}
      {!!trade.tags.length&&<p className="jr-note">Saved tags · {trade.tags.join(' · ')}</p>}
      {feeFinding&&<p className="jr-note">{feeFinding}</p>}
      <p className="jrr-finding">{next}</p>
      <p className="jr-note">Intratrade P/L and excursions require option marks during the trade. These records contain matched fills.</p>
    </section>
    <div className="jrr-attribution">
      <RecapChart label="Recorded P/L at exit" rows={attribution} metric={weekdayPnl}/>
    </div>
  </div>;
}

function RecapScore({rows}){
  const result=useMemo(()=>{
    const trades=rows.map(row=>row.trade);
    return journalScore(trades,journalStats(trades));
  },[rows]);
  const lowest=result.metrics?.reduce((current,metric)=>metric.score<current.score?metric:current);
  return <>
    <Suspense fallback={<p role="status">Loading DESK Score…</p>}><Score result={result}/></Suspense>
    {lowest&&<p className="jrr-finding">{lowest.label} contributed {Math.round(lowest.score)} out of 100, the lowest component score for this recap.</p>}
  </>;
}

function Review({insights,onTrade,onDashboard}){
  const [visible,setVisible]=useState(5);
  const {checks,notes}=insights;
  return <div className="jr-charts">
    <section className="jt-panel jrr-panel">
      <header><h4>Recorded entry checks</h4></header>
      {checks.some(check=>check.count)?<ul className="jrr-checks">{checks.map(check=><li key={check.id}>
        <span>{check.label}</span><b>{check.count?check.missed+' missed / '+check.count+' reviewed':'Unreviewed'}</b>
      </li>)}</ul>:<p className="jrr-empty">No entry checks reviewed for these closes.</p>}
    </section>
    <section className="jt-panel jrr-panel">
      <header><h4>Saved notes</h4><NotePencil size={17} aria-hidden="true"/></header>
      {notes.length?<ul className="jrr-checks jrr-notes">{notes.slice(0,visible).map(({trade,day})=><li key={trade.id}>
        <div><strong>{trade.symbol}</strong><span className="jr-note">{reportDayLabel(day)} · {trade.account}</span></div>
        <p className="jrr-note-text">{trade.notes}</p>
        {onTrade&&<button className="text-button jr-no-print jrr-open-trade" onClick={()=>onTrade(trade.id)}>Open reviewed trade <ArrowRight size={14}/></button>}
      </li>)}</ul>:<p className="jrr-empty">No notes saved for these closes.</p>}
      {visible<notes.length&&<button className="text-button jr-no-print jrr-open-trade" onClick={()=>setVisible(n=>n+5)}>Show more notes</button>}
    </section>
    <section className="jt-panel jrr-next">
      <div><h5>Take into your next review</h5><p>{insights.takeaways.next.text}</p></div>
      <button type="button" className="text-button jrr-open-trade jr-no-print" onClick={onDashboard}>Open journal <ArrowRight size={14}/></button>
    </section>
  </div>;
}

function RecapReader({recap,basis,onTrade,onClose,onDashboard}){
  const [chapter,setChapter]=useState('timing');
  const dialog=useRef(null),heading=useRef(null),sectionHeading=useRef(null),chapterNav=useRef(null);
  const titleId=useId();
  useEffect(()=>{
    const node=dialog.current;
    node.showModal();
    heading.current.focus({preventScroll:true});
    return ()=>node.close();
  },[]);
  const insights=useMemo(()=>recapInsights(recap.rows,basis),[recap.rows,basis]);
  const pages=chapters.filter(([key])=>key==='loss2'?insights.losses.length>1:key==='win2'?insights.wins.length>1:true);
  const page=Math.max(0,pages.findIndex(([key])=>key===chapter));
  const [section,label]=pages[page];
  const standout={loss:insights.loss,loss2:insights.losses[1],win:insights.win,win2:insights.wins[1]};
  function openEvidence(key){
    setChapter(key);
    requestAnimationFrame(()=>{
      chapterNav.current?.querySelector('[aria-current="step"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
      sectionHeading.current?.focus();
    });
  }
  return <dialog className="jrr-reader" ref={dialog} aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <div className="jrr-guide" role="region" aria-label="Recap reader">
      <header className="jrr-reader-header">
        <div><h3 id={titleId} tabIndex={-1} ref={heading}>{labels[recap.kind]}</h3>
          <p>{dates(recap)} · {closeLabel(recap.rows.length)} · {basis==='net'?'Net':'Gross'} P/L{recap.partial&&' · Partial period'}</p></div>
        <div className="jrr-reader-tools jr-no-print">
          <button type="button" className="icon-button" aria-label="Print recap chapter" title="Print recap chapter" onClick={()=>window.print()}><Printer size={19}/></button>
          <button type="button" className="icon-button" aria-label="Back to recaps" title="Back to recaps" onClick={onClose}><X size={20}/></button>
        </div>
      </header>
      <div className="jrr-workspace">
        <nav className="jrr-steps jrr-chapters jr-no-print" ref={chapterNav} aria-label="Recap sections">
          {pages.map(([key,text])=><button type="button" key={key} aria-current={section===key?'step':undefined} onClick={()=>openEvidence(key)}>{text}</button>)}
        </nav>
        <section className="jrr-reader-body" aria-label={label}>
          <h4 className="jrr-section-title" ref={sectionHeading} tabIndex={-1}>{label}</h4>
          {recap.kind==='import'&&section==='timing'&&<p className="jr-note">Imported and screenshot records within the selected dates.</p>}
          {section==='timing'&&<WeekdayTiming rows={recap.rows} basis={basis}/>}
          {section==='performance'&&<Performance insights={insights} basis={basis} onSection={openEvidence}/>}
          {section==='patterns'&&<Patterns insights={insights}/>}
          {section==='score'&&<RecapScore rows={recap.rows}/>}
          {Object.hasOwn(standout,section)&&<StandoutTrade row={standout[section]} kind={section} basis={basis} onTrade={onTrade}
            missingFees={insights.summary.missingFees} insights={insights}/>}
          {section==='review'&&<Review insights={insights} onTrade={onTrade} onDashboard={onDashboard}/>}
        </section>
      </div>
      <footer className="jrr-reader-footer jr-no-print">
        <button type="button" className="button outline" disabled={!page} onClick={()=>openEvidence(pages[page-1][0])}><ArrowLeft size={15}/>Previous</button>
        <small aria-live="polite">Chapter {page+1} of {pages.length}</small>
        {page===pages.length-1?<button type="button" className="button primary" onClick={onClose}>Finish recap <CheckCircle size={16}/></button>:
          <button type="button" className="button outline" onClick={()=>openEvidence(pages[page+1][0])}>Next <ArrowRight size={15}/></button>}
      </footer>
    </div>
  </dialog>;
}

export default function JournalRecaps({rows,range,today,basis,onTrade,onDashboard}){
  const [kind,setKind]=useState('all'),[selected,setSelected]=useState(''),[limit,setLimit]=useState(12);
  const indexRef=useRef(null);
  const recaps=useMemo(()=>journalRecaps(rows,range,today),[rows,range,today]);
  const recap=recaps.find(item=>item.id===selected);
  const filtered=kind==='all'?recaps:recaps.filter(item=>item.kind===kind);
  return <>
    <section className="jt-panel jrr-index" hidden={Boolean(recap)} ref={indexRef}>
      <div className="jrr-steps jr-no-print" role="group" aria-label="Recap type">
        {filters.map(([id,label])=><button key={id} type="button" aria-pressed={kind===id} onClick={()=>{setKind(id);setLimit(12);}}>{label}</button>)}
      </div>
      {!filtered.length?<p className="jrr-empty">{kind==='import'?'No imported closes match these filters.':'No closed trades match these filters.'}</p>:
        <div className="jr-table-scroll" role="region" aria-label="Available recaps" tabIndex={0}>
          <table><thead><tr><th scope="col">Recap</th><th scope="col">Skopje dates</th><th scope="col">Closed records</th><th className="jr-no-print" scope="col"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{filtered.slice(0,limit).map(item=><tr key={item.id}>
              <th scope="row">{labels[item.kind]}</th><td>{dates(item)}{item.partial&&<small>Partial period</small>}</td>
              <td>{formatCount.format(item.rows.length)}</td><td className="jr-no-print"><button className="text-button" aria-label={'Open '+labels[item.kind].toLowerCase()+', '+dates(item)}
                onClick={()=>setSelected(item.id)} data-recap-id={item.id}>Open <ArrowRight size={13}/></button></td>
            </tr>)}</tbody>
          </table>
        </div>}
      {limit<filtered.length&&<button className="text-button jr-no-print jrr-open-trade" onClick={()=>setLimit(n=>n+12)}>Show more recaps</button>}
    </section>
    {recap&&<RecapReader key={recap.id} recap={recap} basis={basis} onTrade={onTrade} onDashboard={onDashboard}
      onClose={()=>{setSelected('');requestAnimationFrame(()=>indexRef.current?.querySelector('[data-recap-id="'+recap.id+'"]')?.focus());}}/>}
  </>;
}
