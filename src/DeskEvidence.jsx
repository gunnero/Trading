import {useEffect,useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {tradingDay} from './data/market-session.mjs';
import {visiblePoll} from './visiblePoll';
import {contractReading} from './data/desk-contract.mjs';

export function SourceChecks({data}){
  const contracts=data.trackedComparison||[data.trackedContract].filter(Boolean);
  const uncertain=data.sources.filter(s=>s.status!=='ok'||s.limited);
  const {clockStamp}=useDisplayTime();
  return <div className="desk-verification">
    {data.generatedAt&&<span>Captured {clockStamp(data.generatedAt)} · </span>}
    {uncertain.length?<>Check coverage · {uncertain.map(s=>s.title).join(', ')}</>:'See individual observation times below.'}
    {contracts.map(item=>{
      const values=contractReading(item);
      const sum=item.ask+item.bid;
      const mid=sum/2,percent=200*(item.ask-item.bid)/sum;
      const checked=values&&Math.abs(values['Premium mid']-mid)<1e-7&&Math.abs(values['Spread %']-percent)<1e-7;
      return <p key={item.key}>{item.symbol} {item.strike}{item.right} · {item.expiry} · {clockStamp(item.at)} · {checked?
        'Mid '+(+mid.toFixed(4))+' · Spread '+percent.toFixed(2)+'% · Recomputed from bid and ask at capture':'No verified bid and ask at capture'}</p>;
    })}
    {data.answer&&<small>Check AI estimates against the source records.</small>}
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
  return <details className="desk-ai-card">
    <summary>{period} · {clockStamp(at)}</summary>
    {result.sources.map(s=><p key={s.id}><a href={'#'+s.route}>{s.title}</a> · {s.status==='ok'?'':s.status+' · '}
      {s.rows?.[0]?[s.rows[0].title,s.rows[0].detail].filter(Boolean).join(' · '):s.message||'No reading'}</p>)}
  </details>;
}
