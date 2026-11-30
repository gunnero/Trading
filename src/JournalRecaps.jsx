import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,CheckCircle,Flag,NotePencil} from '@phosphor-icons/react';
import {duration,money,optionPremium} from './data/journal.mjs';
import {reportDayLabel} from './data/journal-reports.mjs';
import {journalRecaps,recapInsights} from './data/journal-recaps.mjs';
import './journal-recaps.css';

const Chart=lazy(()=>import('./JournalReportChart'));
const formatCount=new Intl.NumberFormat('en-US');
const labels={weekly:'Weekly recap',monthly:'Monthly recap',import:'Import analysis'};
const filters=[['all','All'],['import','Import analysis'],['monthly','Monthly'],['weekly','Weekly']];
const pages=[['performance','Performance'],['patterns','Patterns'],['loss','Largest loss'],['win','Largest win'],['review','Review notes']];
const cumulative={key:'cumulative',format:'money',chart:'line'};
const weekdayPnl={key:'total',format:'money',chart:'bar'};
const closeLabel=n=>formatCount.format(n)+(n===1?' close':' closes');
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

function Performance({insights,basis,onSection}){
  const {summary,curve,drawdown}=insights;
  const finding=summary.total!==null&&summary.total<0&&summary.winRate>50
    ? 'Winning closes outnumbered losing closes, and total P/L was negative.'
    : summary.missingFees&&basis==='net'
      ? 'Some closes are missing recorded fees. Net performance totals and outcome rates are unavailable for this recap.' : '';
  return <>
    <Takeaways takeaways={insights.takeaways} onSection={onSection}/>
    <Values label="Recap performance" items={[
      [basis==='net'?'Net P/L':'Gross P/L',money(summary.total),positive(summary.total)],
      ['Win rate',percent(summary.winRate)],['Profit factor',ratio(summary.profitFactor)],
      ['Average win / loss',ratio(summary.payoff)],['Max drawdown at day close',money(drawdown),positive(drawdown)],
      ['Active exit days',formatCount.format(summary.days)],
    ]}/>
    {finding&&<p className="jrr-finding">{finding}</p>}
    <details className="jrr-more">
      <summary>More performance stats</summary>
      <Values label="Additional performance stats" items={[
        ['Winning closes',summary.wins??'—'],['Losing closes',summary.losses??'—'],['Flat closes',summary.flat??'—'],
        ['Average P/L per close',money(summary.average),positive(summary.average)],['Average holding time',duration(summary.averageHold)],
        ['Matched contracts',formatCount.format(summary.contracts)],['Recorded fees',money(summary.fees)],
      ]}/>
    </details>
    <RecapChart label="Daily cumulative P/L" rows={curve} metric={cumulative}/>
  </>;
}

function Patterns({insights}){
  const {ranked,weekdays,summary,tags}=insights;
  const best=ranked[0],worst=ranked.at(-1);
  return <>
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

function StandoutTrade({row,kind,basis,onTrade,missingFees}){
  if(!row)return <p className="jrr-empty">{missingFees&&basis==='net'
    ?'No matching close with known net P/L for this section.'
    :kind==='win'?'No profitable closes in this recap.':'No losing closes in this recap.'}</p>;
  const {trade,day,seconds}=row;
  return <section className="jt-panel jrr-panel">
    <header><h4>{trade.symbol} {trade.strike} {trade.optionType==='CALL'?'Call':'Put'}</h4>
      <strong className={positive(row[basis])}>{money(row[basis])} {basis}</strong>
    </header>
    <p className="jr-note">{reportDayLabel(day)} · {trade.account}</p>
    {missingFees>0&&basis==='net'&&<p className="jr-note">Ranked among closes with known net P/L.</p>}
    <Values label="Trade details" items={[
      ['Side',trade.position==='short'?'Short':'Long'],['Matched contracts',formatCount.format(trade.quantity)],
      ['Entry premium',optionPremium(trade.entryPrice)],['Exit premium',optionPremium(trade.exitPrice)],
      ['Holding time',duration(seconds)],['Recorded fees',money(trade.fees)],
    ]}/>
    {trade.notes?.trim()&&<p className="jrr-note-text">{trade.notes}</p>}
    {onTrade&&<button className="text-button jr-no-print jrr-open-trade" onClick={()=>onTrade(trade.id)}>Open trade replay <ArrowRight size={14}/></button>}
  </section>;
}

function Review({insights,onTrade}){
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
  </div>;
}

function RecapReader({recap,basis,onTrade,onClose}){
  const [page,setPage]=useState(0);
  const heading=useRef(null),sectionHeading=useRef(null);
  useEffect(()=>{
    heading.current.focus({preventScroll:true});
    heading.current.scrollIntoView({block:'nearest'});
  },[]);
  const insights=useMemo(()=>recapInsights(recap.rows,basis),[recap.rows,basis]);
  const [section,label]=pages[page];
  function openEvidence(key){
    setPage(pages.findIndex(([id])=>id===key));
    requestAnimationFrame(()=>sectionHeading.current?.focus());
  }
  return <section className="jrr-reader" aria-label="Recap reader">
    <header className="jrr-reader-header">
      <div><h3 tabIndex={-1} ref={heading}>{labels[recap.kind]}</h3>
        <p>{dates(recap)} · {closeLabel(recap.rows.length)}{recap.partial&&' · Partial period'}</p></div>
      <button className="button outline jr-no-print" onClick={onClose}><ArrowLeft size={15}/>Back to recaps</button>
    </header>
    {recap.kind==='import'&&<p className="jr-note jrr-import-note">Uses imported and screenshot records within the selected dates.</p>}
    <nav className="jrr-steps jr-no-print" aria-label="Recap sections">
      {pages.map(([key,text],index)=><button type="button" key={key} aria-current={section===key?'step':undefined} onClick={()=>setPage(index)}>{text}</button>)}
    </nav>
    <section className="jrr-reader-body" aria-label={label}>
      <h4 className="jrr-section-title" ref={sectionHeading} tabIndex={-1}>{label}</h4>
      {section==='performance'&&<Performance insights={insights} basis={basis} onSection={openEvidence}/>}
      {section==='patterns'&&<Patterns insights={insights}/>}
      {(section==='win'||section==='loss')&&<StandoutTrade row={insights[section]} kind={section} basis={basis} onTrade={onTrade} missingFees={insights.summary.missingFees}/>}
      {section==='review'&&<Review insights={insights} onTrade={onTrade}/>}
    </section>
    <footer className="jrr-reader-footer jr-no-print">
      <button className="button outline" disabled={!page} onClick={()=>setPage(index=>index-1)}><ArrowLeft size={15}/>Previous</button>
      <small>{page+1} / {pages.length}</small>
      <button className="button outline" disabled={page===pages.length-1} onClick={()=>setPage(index=>index+1)}>Next <ArrowRight size={15}/></button>
    </footer>
  </section>;
}

export default function JournalRecaps({rows,range,today,basis,onTrade}){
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
    {recap&&<RecapReader key={recap.id} recap={recap} basis={basis} onTrade={onTrade}
      onClose={()=>{setSelected('');requestAnimationFrame(()=>indexRef.current?.querySelector('[data-recap-id="'+recap.id+'"]')?.focus());}}/>}
  </>;
}
