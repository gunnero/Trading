import {visiblePoll} from './visiblePoll';
import {useDailyView} from './useDeskView';
import {marketDay} from './data/calendar.mjs';
import {useEffect,useRef,useState} from 'react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {zoneText} from './data/market';

const url='/api/desk/setup-alerts';

async function callAlerts(input,signal) {
  const response=await apiFetch(url,{signal,...(input&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)})});
  if (!response.ok) throw Error('Setup alerts are unavailable. Try again shortly.');
  return response.json();
}

export function useDeskSetupAlerts() {
  const [feed,setFeed]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const pending=useRef(null),controller=useRef(null);
  useEffect(()=>{
    const life=new AbortController();
    controller.current=life;
    async function refresh() {
      if (document.hidden || pending.current || life.signal.aborted) return;
      const request=new AbortController();
      pending.current=request;
      try {
        const data=await callAlerts(null,AbortSignal.any([life.signal,request.signal,AbortSignal.timeout(10000)]));
        if (pending.current===request && !life.signal.aborted) {setFeed(data);setError('');}
      } catch (err) {
        if (pending.current===request && !life.signal.aborted) setError(err.message);
      } finally {if(pending.current===request)pending.current=null;}
    }
    const stop=visiblePoll(refresh,30000);
    return ()=>{life.abort();stop();};
  },[]);
  async function change(input) {
    if (busy) return;
    const signal=controller.current.signal;
    pending.current?.abort();
    const request=new AbortController();
    pending.current=request;
    setBusy(true);
    try {
      const data=await callAlerts(input,AbortSignal.any([signal,request.signal,AbortSignal.timeout(10000)]));
      if (!signal.aborted) {setFeed(data);setError('');}
    } catch (err) {
      if (!signal.aborted) setError(err.message);
    } finally {
      if(pending.current===request)pending.current=null;
      if (!signal.aborted) setBusy(false);
    }
  }
  return {feed,error,busy,change};
}

const states={empty:'No current supply or demand levels.',scanning:'Checking saved levels…',ready:'Watching confirmed setups.',partial:'Scan coverage is incomplete.',
  closed:'Waiting for the regular U.S. session.',unavailable:'The scan is temporarily unavailable.',idle:'Waiting for the next check.'};

export function MonitorStatus({feed}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const c=feed?.coverage;
  return <div className="monitor-status">
    <strong>{feed?.enabled?states[feed.scanState]:'Monitoring paused'}</strong>
    {feed?.enabled&&c&&<span>{c.day} · {c.checked}/{c.eligible} eligible listings checked · {c.unavailable} unavailable
      {c.through?' · Covered through '+clockStamp(c.through*1000)+' '+zoneLabel:''}</span>}
    {feed?.enabled&&feed.lastScan&&<span>Last scan {clockStamp(feed.lastScan)} {zoneLabel}</span>}
  </div>;
}

export function DeskSetupAlerts({alerts}) {
  const {feed,error,busy,change}=alerts;
  const {clockStamp,zoneLabel}=useDisplayTime();
  return <section className="desk-ai-card desk-setup-alerts" aria-label="DESK setup alerts">
    <header><h2>Setup alerts</h2><a className="text-button" href="#journal/strategy">Strategy history</a></header>
    <p className="desk-ai-muted">DESK checks saved levels during the regular U.S. session and adds confirmed break-and-retest setups here. New confirmations use the active scan rules. Each loss alert uses the rules and freshness window saved with its original confirmation. Monitoring continues while this page is closed.</p>
    {error&&<p className="desk-ai-warning" role="alert">{error}</p>}
    {!feed&&!error&&<p className="desk-ai-muted" role="status">Loading setup alerts…</p>}
    {feed && <>
      <div className="desk-review-toolbar">
        <button type="button" className="button secondary" disabled={busy} onClick={()=>void change({action:feed.enabled?'disable':'enable'})}>
          {feed.enabled?'Pause setup alerts':'Enable setup alerts'}</button>
        {feed.unread>0&&<button type="button" className="button secondary" disabled={busy}
          onClick={()=>void change({action:'seen',through:feed.alerts[0]?.sequence})}>Mark alerts read</button>}
      </div>
      <MonitorStatus feed={feed}/>
      {feed.alerts.length ? <ul>{feed.alerts.map(item=><li key={item.id}>
        <strong>{item.symbol} · {item.direction} {item.lostAt?'setup invalidated':'retest'} · {item.timeframe}{item.unread?' · New':''}</strong>
        <span>{clockStamp(item.lostAt||item.confirmedAt)} {zoneLabel} · Zone {zoneText(item.zone)} · {item.source} · {item.ruleVersion?.id?'Rules v'+item.ruleVersion.id:item.ruleVersion?'Desk defaults':'Earlier configuration'}</span>
        {item.lostAt&&<span className="amber">{item.reason} · Originally confirmed {clockStamp(item.confirmedAt)}</span>}
      </li>)}</ul> : <p className="desk-ai-muted">{feed.enabled?'Confirmed setups will appear here.':'Setup monitoring is paused.'}</p>}
    </>}
  </section>;
}

export function useSetupLosses(feed,now){
  const day=marketDay(now);
  const [saved,dismiss]=useDailyView('trading-desk.dismissed-loss.v1',day);
  const dismissed=Number.isSafeInteger(saved)?saved:0;
  const losses=feed?.alerts?.filter(a=>a.unread&&a.lostAt&&a.sequence>dismissed&&a.day===day)||[];
  return {losses,dismiss:()=>dismiss(Math.max(...losses.map(item=>item.sequence)))};
}

export function SetupLossNotice({losses,dismiss,onReview}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  if(!losses.length)return null;
  const latest=losses[0];
  return <aside className="notice setup-loss" role="status">
    <span><b>{latest.symbol} · {latest.timeframe} {latest.direction} setup invalidated</b> · {latest.reason} · {clockStamp(latest.lostAt)} {zoneLabel}</span>
    <a href="#ask/alerts" onClick={onReview} className="text-button">Review alerts ({losses.length})</a>
    <button className="text-button" onClick={dismiss}>Dismiss notice</button>
  </aside>;
}
