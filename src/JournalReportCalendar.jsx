import {useMemo,useRef} from 'react';
import {ArrowDown,CaretLeft,CaretRight,Minus,Plus} from '@phosphor-icons/react';
import {journalDateInRange,money} from './data/journal.mjs';
import {groupReport,reportCalendarWeeks,reportDayLabel,summarizeReport} from './data/journal-reports.mjs';
import './journal-report-calendar.css';

const monthName=new Intl.DateTimeFormat('en-US',{month:'long',timeZone:'UTC'});
const fullMonth=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
const compactMoney=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:1});
const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const countLabel=value=>value+' '+(value===1?'close':'closes');
const tone=group=>!group?'empty':group.total===null?'unknown':group.total>0?'gain':group.total<0?'loss':'flat';
const monthDate=month=>new Date(month+'-01T12:00:00Z');
const monthKey=(year,index)=>year+'-'+String(index+1).padStart(2,'0');
const dayNumber=date=>Number(date.slice(-2));
function shortMoney(value){
  if(value===null)return '—';
  if(Math.abs(value)>=1000)return compactMoney.format(value);
  return money(value).replace(/\.00$/,'');
}
function monthStep(month,delta){
  const date=monthDate(month);
  date.setUTCMonth(date.getUTCMonth()+delta);
  return date.toISOString().slice(0,7);
}
function dayLabel(date,group,inRange,basis){
  if(!inRange)return date+', outside selected range';
  if(!group)return date+', no closed records';
  const total=group.total===null?'net P/L unavailable':money(group.total)+' '+basis;
  return date+', '+total+', '+countLabel(group.count);
}

function MonthMiniature({month,active,today,range,days,total,basis,onSelect}){
  const weeks=reportCalendarWeeks(month);
  const cells=weeks.flat();
  const date=monthDate(month);
  return <button type="button" className="jrc-mini" aria-pressed={active} aria-label={fullMonth.format(date)}
    aria-description={total?(total.total===null?'Net P/L unavailable':money(total.total))+' · '+countLabel(total.count):'No closed records in the selected dates'}
    onClick={()=>onSelect(month)}>
    <span className="jrc-mini-title"><strong>{monthName.format(date)}</strong>{total&&<small className={'jrc-text-'+tone(total)}>{shortMoney(total.total)}</small>}</span>
    <span className="jrc-mini-grid" aria-hidden="true">
      {weekdays.map(label=><span key={label} className="jrc-mini-weekday">{label.slice(0,1)}</span>)}
      {Array.from({length:42},(_,index)=>{
        const key=cells[index];
        if(!key)return <span className="jrc-pad" key={index}/>;
        const group=days.get(key),inside=journalDateInRange(key,range);
        return <span className={'jrc-mini-day jrc-'+tone(group)+(inside?'':' jrc-outside')+(today===key?' jrc-today':'')}
          title={dayLabel(key,group,inside,basis)} key={key}>{dayNumber(key)}</span>;
      })}
    </span>
  </button>;
}

export default function JournalReportCalendar({month,today,range,rows,basis,day,onDay,onMonth,onYear,onFullYear}){
  const monthHeading=useRef(null);
  const year=month.slice(0,4);
  const partialYear=(range.from&&range.from>year+'-01-01')||(range.to&&range.to<year+'-12-31');
  const yearRows=useMemo(()=>rows.filter(row=>row.day.startsWith(year+'-')),[rows,year]);
  const byDay=useMemo(()=>new Map(groupReport(yearRows,'day',basis).map(group=>[group.key,group])),[yearRows,basis]);
  const byMonth=useMemo(()=>new Map(groupReport(yearRows,'month',basis).map(group=>[group.key,group])),[yearRows,basis]);
  const weeks=useMemo(()=>reportCalendarWeeks(month),[month]);
  const weekTotals=useMemo(()=>weeks.map(week=>summarizeReport(week.flatMap(date=>byDay.get(date)?.rows||[]),basis)),[weeks,byDay,basis]);
  function showMonth(){
    monthHeading.current.focus({preventScroll:true});
    monthHeading.current.scrollIntoView({block:'start'});
  }
  return <>
    <section className="jt-panel jrc-year" aria-labelledby="jrc-year-title">
      <header className="jrc-heading">
        <div className="jrc-heading-title">
          <h3 id="jrc-year-title">Trading year</h3>
          <div className="jrc-stepper jr-no-print" aria-label="Calendar year">
            <button className="icon-button" type="button" aria-label="Previous calendar year" title="Browse the previous year and update the date filter if needed" disabled={year==='0000'} onClick={()=>onYear(-1)}><CaretLeft/></button>
            <strong aria-live="polite">{year}</strong>
            <button className="icon-button" type="button" aria-label="Next calendar year" title="Browse the next year and update the date filter if needed" disabled={year==='9999'} onClick={()=>onYear(1)}><CaretRight/></button>
          </div>
          <strong className="jrc-print-year">{year}</strong>
        </div>
        <div className="jrc-year-actions jr-no-print">
          {partialYear&&<button className="text-button" type="button" onClick={onFullYear}>Show full year</button>}
          <button className="text-button jrc-show-month" type="button" onClick={showMonth}>Go to month <ArrowDown size={13}/></button>
        </div>
      </header>
      <div className="jrc-legend" aria-label="Calendar legend">
        <span><Plus aria-hidden="true"/>Profit</span><span><Minus aria-hidden="true"/>Loss</span>
        <span><i className="jrc-flat" aria-hidden="true"/>Flat</span><span><i className="jrc-unknown" aria-hidden="true"/>P/L unavailable</span>
        <span><i className="jrc-empty" aria-hidden="true"/>No close</span>
      </div>
      <div className="jrc-mini-layout">
        {Array.from({length:12},(_,index)=>{
          const key=monthKey(year,index);
          return <MonthMiniature key={key} month={key} active={key===month} today={today} range={range} days={byDay} total={byMonth.get(key)}
            basis={basis} onSelect={next=>{onMonth(next);showMonth();}}/>;
        })}
      </div>
    </section>
    <section className="jt-panel jrc-month" aria-labelledby="jrc-month-title">
      <header className="jrc-heading">
        <div className="jrc-heading-title">
          <h3 id="jrc-month-title" ref={monthHeading} tabIndex={-1}>{fullMonth.format(monthDate(month))} P/L calendar</h3>
          <div className="jrc-stepper jr-no-print" aria-label="Calendar month">
            <button className="icon-button" type="button" aria-label="Previous calendar month" disabled={month==='0000-01'} onClick={()=>onMonth(monthStep(month,-1))}><CaretLeft/></button>
            <button className="icon-button" type="button" aria-label="Next calendar month" disabled={month==='9999-12'} onClick={()=>onMonth(monthStep(month,1))}><CaretRight/></button>
          </div>
        </div>
        <button className="button outline jr-no-print" type="button" onClick={()=>onMonth(today.slice(0,7))}>This month</button>
      </header>
      <div className="jrc-month-layout">
        <div className="jrc-days" aria-label="Daily P/L">
          {weekdays.map(label=><span key={label} className="jrc-weekday">{label}</span>)}
          {weeks.flat().map((date,index)=>{
            if(!date)return <span className="jrc-pad" aria-hidden="true" key={index}/>;
            const group=byDay.get(date),inside=journalDateInRange(date,range);
            return <button type="button" className={'jrc-day jrc-'+tone(group)+(today===date?' jrc-today':'')}
              aria-label={dayLabel(date,group,inside,basis)} aria-pressed={date===day} aria-current={today===date?'date':undefined}
              disabled={!inside} key={date} title={dayLabel(date,group,inside,basis)} onClick={()=>onDay(date===day?'':date)}>
              <span>{dayNumber(date)}</span>
              {group&&<><strong className={'jrc-text-'+tone(group)}>{shortMoney(group.total)}</strong><small>{countLabel(group.count)}</small></>}
            </button>;
          })}
        </div>
        <div className="jrc-weekly" aria-label="Weekly P/L">
          <strong className="jrc-weekday">Weekly P/L</strong>
          <ol role="list">{weekTotals.map((week,index)=>{
            const dates=weeks[index].filter(Boolean);
            return <li className={'jrc-week jrc-'+tone(week.count?week:null)} key={dates[0]}
              title={reportDayLabel(dates[0])+' – '+reportDayLabel(dates.at(-1))}>
              <span>Week {index+1}</span><strong className={'jrc-text-'+tone(week)}>{money(week.total)}</strong>
              <small>{countLabel(week.count)}</small>
            </li>;
          })}</ol>
        </div>
      </div>
      <small>{basis==='net'?'Net':'Gross'} P/L · Sunday–Saturday weeks · Skopje exit dates</small>
    </section>
  </>;
}
