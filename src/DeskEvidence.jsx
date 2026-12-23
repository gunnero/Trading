import {useEffect,useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {tradingDay} from './data/market-session.mjs';
import {visiblePoll} from './visiblePoll';
import {chainClock} from './data/option-chain.mjs';
import {contractReading} from './data/desk-contract.mjs';

export function SourceChecks({data,openContract,showChart}){
  const contracts=data.trackedComparison||[data.trackedContract].filter(Boolean);
  const uncertain=data.sources.filter(s=>s.status!=='ok'||s.limited);
  const {clockStamp}=useDisplayTime();
  return <div className="desk-verification">
    {data.generatedAt&&<span>Captured {clockStamp(data.generatedAt)} · </span>}
    {uncertain.length?<>Check coverage · {uncertain.map(s=>s.title).join(', ')}</>:'See individual observation times below.'}
    {contracts.map((item,index)=>{
      const values=contractReading(item);
      const sum=item.ask+item.bid;
      const mid=sum/2,percent=200*(item.ask-item.bid)/sum;
      const checked=values&&Math.abs(values['Premium mid']-mid)<1e-7&&Math.abs(values['Spread %']-percent)<1e-7;
      const listing=item.listing||item.symbol;
      const linked=openContract&&/^(?:[A-Z_]+:)?[A-Z][A-Z0-9.]{0,12}$/.test(listing)&&listing.split(':').at(-1)===item.symbol&&
        item.expiry>=chainClock(Date.now(),item.symbol).first;
      const recent=key=>Number.isSafeInteger(item[key])&&item[key]>=0&&item[key+'At']>=item.at-300000&&item[key+'At']<=item.at+1000;
      return <p key={item.key}>{data.trackedComparison&&<strong>{'ABCD'[index]} · </strong>}{item.symbol} {item.strike}{item.right} · {item.expiry} · {clockStamp(item.at)} · {checked?
        'Mid '+(+mid.toFixed(4))+' · Spread '+percent.toFixed(2)+'% · Recomputed from bid and ask at capture':'No verified bid and ask at capture'}
        {checked&&<> · Width {+(item.ask-item.bid).toFixed(4)}
          {recent('volume')&&recent('oi')&&item.oi>0&&<> · Volume / OI {+(item.volume/item.oi).toFixed(3)}×</>}
          {Number.isFinite(values.Underlying)&&<> · Spot minus strike {+(values.Underlying-item.strike).toFixed(4)}</>}
        </>}
        {linked&&<> · <button className="text-button" type="button" onClick={()=>openContract({marketKey:listing,expiry:item.expiry,center:item.strike,selected:item.key})}>
          Open {item.symbol} {item.strike}{item.right} in chain</button></>}
      </p>;
    })}
    {data.reviewCharts?.map(chart=>{
      const bar=chart.candles.findLast(c=>c.status==='completed');
      if(!bar)return null;
      const cited=chart.candles.filter(c=>c!==bar&&c.at&&data.answer?.text?.includes(c.at));
      return <p key={chart.id}>
        <button className="text-button" type="button" onClick={()=>showChart({id:chart.id,at:bar.at})}>Inspect {chart.key} · {chart.frame} · {clockStamp(bar.at)}</button>
        {' '}· Completed bar · Close {bar.close} · Range {+(bar.high-bar.low).toFixed(4)}
        {bar.open>0&&<> · Open to close {((bar.close/bar.open-1)*100).toFixed(2)}%</>}
        {cited.map(c=><span key={c.at}> · <button className="text-button" type="button" onClick={()=>showChart({id:chart.id,at:c.at})}>
          Inspect {chart.key} · {chart.frame} · {clockStamp(c.at)} · {c.status}</button></span>)}
      </p>;
    })}
    {data.answer&&!data.answer.figureChecks&&<small>{data.answer.checked?.length?'Matched to captured readings · '+data.answer.checked.join(', ')+'. ':''}Only listed figures were checked against captured data. Review free-form calculations, scenarios and all other figures manually.</small>}
  </div>;
}

export function SessionDigest({data,request}){
  const [current,set]=useState(null);
  const {clockStamp}=useDisplayTime();
  useEffect(()=>{
    if(!request)return;
    const life=new AbortController();
    const stop=visiblePoll(async()=>{
      try{
        const next=await request('briefing',null,life.signal);
        if(!life.signal.aborted)set(next);
      }catch{if(!life.signal.aborted)set(false);}
    },600000);
    return ()=>{life.abort();stop();};
  },[request]);
  const result=data||current;
  if(!result?.day||!result.sources)return current===false?<small>Session summary unavailable.</small>:null;
  const session=tradingDay(result.day);
  const at=Date.parse(result.generatedAt);
  const period=session.kind!=='session'?'Closed session':at>=Date.parse(session.close)?'Closing review':
    at>=Date.parse(session.open)+9000000?'Midday review':'Morning preparation';
  return <details className="desk-ai-card desk-studies">
    <summary>{period} · {clockStamp(at)}</summary>
    {result.sources.map(s=><p key={s.id}><a href={'#'+s.route}>{s.title}</a> · {s.status==='ok'?'':s.status+' · '}
      {s.rows?.[0]?[s.rows[0].title,s.rows[0].detail].filter(Boolean).join(' · '):s.message||'No reading'}</p>)}
    {result.studies&&<>
      <h3>Saved session reports</h3>
      <small>DESK records up to 15 reports. Morning starts 90 minutes before the open, midday 2½ hours after the open and closing 5 minutes after the bell. Reports use available sources during each window.</small>
      {result.studies.error?<p role="status">Report storage unavailable.</p>:!result.studies.reports.length&&<p>No reports captured yet.</p>}
      {result.studies.reports.map(report=><details key={report.generatedAt}>
        <summary>{report.phase} · {report.day} · {clockStamp(report.generatedAt)}</summary>
        <p>{report.schedule}</p>
        {report.changes?.length?report.changes.map(line=><p key={line}><strong>{line}</strong></p>):<small>No comparable earlier quote from this session.</small>}
        {report.items.map(item=><section key={item.id}>
          <p><strong>{item.title}</strong> · {item.status}{item.limited?' · Selected records':''}{item.asOf&&' · '+clockStamp(item.asOf)}</p>
          {item.message&&<small>{item.message}</small>}
          <ul>{item.rows.map((row,index)=><li key={index}>{row.title}<span>{row.detail}</span></li>)}</ul>
        </section>)}
      </details>)}
    </>}
  </details>;
}
