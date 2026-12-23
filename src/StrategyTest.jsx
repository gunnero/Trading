import {optionIdentity,matchesSession,comparePremium} from './data/model-premiums.mjs';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useScanRules} from './ScanRules';
import {defaultRules} from './data/scan-rules.mjs';
import {tradeListings} from './data/journal-chart.mjs';
import {optionPremium} from './data/journal.mjs';
import {addDays,marketDay} from './data/calendar.mjs';
import {testSession,sampleDates,sampleUse,testInstrument,optionReplay} from './data/strategy-test.mjs';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';

async function read(path,signal){
  const response=await apiFetch(path,{signal});
  if(!response.ok)throw Error('Requested history is unavailable.');
  return response.json();
}

function MatchedPremium({test,trade,history}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const matches=useMemo(()=>test.rows.flatMap(r=>matchesSession(trade,test.symbol,r.day)?
    (r.fills||[]).map(fill=>({day:r.day,version:r.v,fill,reading:comparePremium(history,trade,test.symbol,r.day,fill)})):[]),
    [test,trade,history]);
  if(!matches.length)return <p>No modeled intervals for this contract’s symbol and session dates.</p>;
  const format=value=>Number.isFinite(value)?optionPremium(value):'—';
  return <section aria-label="Premium comparison at modeled times">
    <strong>{trade.symbol} {trade.expiration} {trade.strike} {trade.optionType} · {history.provider} · {history.status}</strong>
    <p>Recorded one-minute closes at modeled entry and exit times, in USD per share. Times use {zoneLabel}. These retrospective prices can fall outside the actual hold. They do not change simulated share results or represent executable fills.</p>
    <div className="record-table"><table>
      <thead><tr><th>Session and rules</th><th>Entry time</th><th>Exit time</th><th>Premium change</th></tr></thead>
      <tbody>{matches.map(({day,version,fill,reading})=><tr key={day+'-'+version+'-'+fill.at}>
        <td>{day} · {version?'v'+version:'Default'} · {fill.direction}</td>
        <td>{clockTime(fill.at*1000)} · {format(reading.entry)}</td>
        <td>{clockTime(fill.exitAt*1000)} · {format(reading.exit)}</td>
        <td>{reading.reason||(reading.missing?reading.missing+' missing minutes':format(reading.change))}</td>
      </tr>)}</tbody>
    </table></div>
    <small>Each close must end exactly at the displayed time. Any missing minute blocks the difference. No prices are carried forward.</small>
  </section>;
}

function PremiumReplay({groups,verified,test}){
  const [selected,pick]=useState(''),[result,set]=useState(null),[cursor,move]=useState(0);
  const life=useRef();
  const {journalStamp,zoneLabel}=useDisplayTime();
  useEffect(()=>()=>life.current?.abort(),[]);
  const choices=useMemo(()=>groups.flatMap(g=>g.trades.map(t=>({
    key:JSON.stringify([g.account,optionIdentity(t),verified.has(t)]),t,journal:verified.has(t)?'ibkr':'workspace',
  }))).sort((a,b)=>Date.parse(b.t.entryAt)-Date.parse(a.t.entryAt)),[groups,verified]);
  const choice=choices.find(row=>row.key===selected);
  const data=selected===result?.key&&choice?result:null;
  const rows=data?.rows||[],current=rows[cursor];
  async function load(){
    life.current?.abort();
    const token=new AbortController();
    life.current=token;
    set({key:selected,busy:true});move(0);
    try{
      const params=new URLSearchParams({trade:choice.t.id,journal:choice.journal,interval:'1m',compare:'1'});
      const history=await read('/api/market/option-history?'+params,AbortSignal.any([token.signal,AbortSignal.timeout(80000)]));
      if(history.comparison!==optionIdentity(choice.t)){
        if(!token.signal.aborted)set({key:selected,error:'Trade identity changed or missing. Reopen Journal center.'});
        return;
      }
      const rows=optionReplay(history,choice.t);
      if(!token.signal.aborted)set({key:selected,rows,history,status:history.status,provider:history.provider,
        error:!rows.length&&(history.message||'No complete one-minute premium bars while this position was open.')});
    }catch{if(!token.signal.aborted)set({key:selected,error:'Contract history unavailable.'});}
  }
  return <details>
    <summary>Replay recorded option premiums</summary>
    <p>Choose an actual journal contract. Loading requests its saved data and available history from configured providers. The replay slider covers only complete one-minute bars during the actual hold. Run a share test above to compare premiums on matching days.</p>
    <div className="record-line">
      <label>Saved contract<select value={selected} onChange={e=>{life.current?.abort();pick(e.target.value);set(null);}}>
        <option value="">Choose a trade</option>
        {choices.map(({t,key})=><option key={key} value={key}>{t.firm} · {t.account} · {journalStamp(t.entryAt)} · {t.symbol} {t.expiration} {t.strike} {t.optionType}</option>)}
      </select></label>
      <button className="button secondary" type="button" disabled={!choice||data?.busy} onClick={load}>{data?.busy?'Loading…':'Load premiums'}</button>
    </div>
    {test?.rows&&data?.history&&<MatchedPremium test={test} trade={choice.t} history={data.history}/>}
    {data?.error&&<p role="status">{data.error}</p>}
    {current&&<>
      <p>{data.provider} · {data.status} · {cursor+1}/{rows.length} bars · {journalStamp(current.end*1000)} {zoneLabel} {current.gap&&' · Gap before this bar'}</p>
      <div className="record-line">
        <button type="button" className="button secondary" disabled={!cursor} onClick={()=>move(cursor-1)}>Previous bar</button>
        <input type="range" aria-label="Premium replay position" min={0} max={rows.length-1} value={cursor} onChange={e=>move(Number(e.target.value))}/>
        <button type="button" className="button secondary" disabled={cursor===rows.length-1} onClick={()=>move(cursor+1)}>Next bar</button>
      </div>
      <p>Open {optionPremium(current.ohlc[0])} · High {optionPremium(current.ohlc[3])} · Low {optionPremium(current.ohlc[2])} · Close {optionPremium(current.ohlc[1])} · Volume {current.volume}</p>
      <small>USD per share. Actual trades can differ from executable quotes. This replay stays separate from the hypothetical share test.</small>
    </>}
  </details>;
}

function Results({result}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const {symbol,held,usage,rows,selected,source,cached}=result;
  return <>
    <p role="status">{symbol} · {held?usage.eligible?'First held-out evaluation':'Exploratory replay':'Development'} · {source} · {cached?'Cached candles':'Historical candles'} · {zoneLabel}</p>
    {held&&usage.repeated.length>0&&<p>Previously used dates · {usage.repeated.join(', ')}. This sample no longer qualifies as unseen.</p>}
    {usage.newer&&<p>A selected rule version postdates the start of this sample.</p>}
    {selected.map(version=>{
      const sample=rows.filter(row=>row.v===version.id),fills=sample.flatMap(r=>r.fills||[]);
      const days=sample.filter(r=>r.fills||r.reason==='No eligible confirmation').length;
      return <p key={version.id}><strong>{version.id?'v'+version.id:'Default'}</strong> · {days}/{sample.length} sessions evaluated · {fills.length} modeled fills
        {fills.length>0&&' · Net $'+fills.reduce((s,f)=>s+f.net,0).toFixed(4)+' · Costs $'+fills.reduce((s,f)=>s+f.costs,0).toFixed(4)}</p>;
    })}
    {rows.map(r=><details key={r.day+'-'+r.v}>
      <summary>{r.day} · {r.v?'v'+r.v:'Default'} · {r.reason||r.fills.length+' fills · Net $'+r.net.toFixed(4)}</summary>
      {r.sheet&&<small>Pre-open sheet version {r.sheet}</small>}
      {r.fills?.map(fill=><p key={fill.at}>{fill.direction} · {fill.filled}/{fill.requested} shares{fill.filled<fill.requested?' · Partial entry':''} · {clockTime(fill.at*1000)} {fill.entry} → {clockTime(fill.exitAt*1000)} {fill.exit} · Gross {fill.gross.toFixed(4)} · Costs {fill.costs.toFixed(4)} · Net {fill.net.toFixed(4)} USD</p>)}
      {r.skipped?.map(item=><p key={item.at}>{clockTime(item.at*1000)} · {item.reason}</p>)}
      {r.reason&&<p>{r.reason}</p>}
    </details>)}
  </>;
}

export function StrategyTest({records,groups,verified}){
  const [open,show]=useState(false),[result,set]=useState(),[busy,wait]=useState(false);
  const life=useRef();
  useEffect(()=>()=>life.current?.abort(),[]);
  const profile=useScanRules(open);
  const versions=[{id:0,rules:defaultRules},...profile.versions||[]];
  const today=marketDay(Date.now());
  async function run(event){
    event.preventDefault();
    if(busy)return;
    const form=new FormData(event.currentTarget),symbol=form.get('ticker'),id=tradeListings(symbol,[])[0].id;
    const terms=Object.fromEntries(['fee','spread','slip','quantity','maxBars','volumePct','maxGap'].map(name=>[name,form.get(name)===''?null:+form.get(name)]));
    terms.partial=form.has('partial');
    const selected=[...new Set([+form.get('first'),+form.get('second')])].map(id=>versions.find(r=>r.id===id));
    const held=form.get('sample')==='held';
    set(null);wait(true);
    const token=new AbortController();life.current=token;
    try{
      const split=sampleDates(form.get('from'),form.get('to'),+form.get('holdout'));
      const days=held?split.holdout:split.development;
      const usage=sampleUse(days,records.entries,selected,held);
      const params=new URLSearchParams({symbol:id,interval:'2m',from:addDays(days[0],-7),to:days.at(-1)});
      const signal=AbortSignal.any([token.signal,AbortSignal.timeout(45000)]);
      const history=await read('/api/market/trade-history?'+params,signal);
      if(history.symbol!==id||history.timeframe!=='2m'||!['ok','stale'].includes(history.status))throw Error('No verified 2m history for this selection.');
      const rows=[];
      for(const day of days){
        const archive=await read('/api/workspace/level-evidence?day='+day,signal);
        const item=testInstrument(archive,day,symbol);
        for(const version of selected){
          const test=item?testSession(history,day,item,version.rules,terms):{day,reason:'No verified pre-open sheet'};
          rows.push({v:version.id,sheet:item?.version,...test});
        }
      }
      if(signal.aborted)throw Error('History timed out.');
      if(rows.some(r=>r.fills||r.reason==='No eligible confirmation')){
        const record={symbol,days:days.join(','),sample:held?'held':'development',terms:JSON.stringify(terms),
          rules:JSON.stringify(selected),eligible:String(usage.eligible)};
        if(!await records.change('sample-'+crypto.randomUUID(),record))throw Error('Could not record these sample dates. Reopen the journal before retrying.');
      }
      if(!token.signal.aborted)set({symbol,usage,selected,rows,held,source:history.provider||'Market history',cached:history.status!=='ok'});
    }catch(error){if(!token.signal.aborted)set({error:error.message});}
    finally{wait(false);}
  }
  return <details onToggle={e=>show(e.currentTarget.open)}>
    <summary>Historical strategy test · 2m</summary>
    <p>Compare saved rules on completed sessions using only versions of levels saved by the open. Choose up to 24 calendar days. Reserve the newest closed sessions as a separate sample.</p>
    <form onSubmit={run} onChange={()=>set(null)}>
      <fieldset disabled={busy} className="record-line">
        <label>Symbol<select name="ticker"><option>QQQ</option><option>SPY</option></select></label>
        <label>From<input type="date" name="from" required defaultValue={addDays(today,-13)} max={today}/></label>
        <label>Through<input type="date" name="to" required defaultValue={today} max={today}/></label>
        {['first','second'].map((name,i)=><label key={name}>Rule set {i+1}<select name={name}>
          {versions.map(v=><option key={v.id} value={v.id}>{v.id?'v'+v.id:'Default'}</option>)}</select></label>)}
        <label>Reserve sessions<input name="holdout" required type="number" min={1} max={17} defaultValue={2}/></label>
        <label>Test sample<select name="sample"><option value="earlier">Development</option><option value="held">Reserved sessions</option></select></label>
        {[['spread','Full spread per share'],['fee','Order fee per side'],['slip','Slippage per share each side']].map(([name,label])=>
          <label key={name}>{label} USD<input required name={name} type="number" step=".0001" min="0" max="100"/></label>)}
        <label>Shares<input name="quantity" required type="number" min={1} max={10000} defaultValue={1}/></label>
        <label>Hold bars · 0 to close<input name="maxBars" required type="number" min={0} max={195} defaultValue={0}/></label>
        <label>Max entry gap USD<input name="maxGap" type="number" min={0} step=".0001" placeholder="No limit"/></label>
        <label>Max % prior volume · 0 off<input name="volumePct" type="number" min={0} max={100} step=".01" required defaultValue={1}/></label>
        <label><span><input name="partial" type="checkbox"/> Allow partial entries up to volume limit</span></label>
        <button className="button secondary" disabled={!records.ready||records.busy||!profile.versions||!!profile.error}>{busy?'Testing…':'Run test'}</button>
      </fieldset>
    </form>
    <small>Simulated shares enter at the next open after confirmation. Exit at the selected bar close or session close, with one position at a time. Fees apply twice. Each fill pays half the spread and slippage. Entry capacity uses the preceding candle’s volume. A shortfall skips the order unless partial entries are enabled, which cancels the remainder. Exits assume a full fill. Impact and borrowing costs are unknown.</small>
    <p>Running saves the sample dates, rule versions and terms privately. Previously tested dates and later rule versions disqualify a first evaluation. Desk cannot verify prior use outside this tester.</p>
    {profile.error&&<p>{profile.error}</p>}
    {result?.error?<p role="alert">{result.error}</p>:result?.rows&&<Results result={result}/>}
    <PremiumReplay test={result} groups={groups} verified={verified}/>
  </details>;
}
