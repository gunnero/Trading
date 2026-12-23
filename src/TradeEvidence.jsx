import {useState} from 'react';
import {useRecords} from './PrivateRecords';
import {useScanRules} from './ScanRules';
import {checkedRules,defaultRules,fields,ruleLabel} from './data/scan-rules.mjs';
import {reviewKey} from './data/review-stats.mjs';
import {reviewTrade} from './data/journal-review.mjs';
import {useDisplayTime} from './DisplayTime';
import {optionPremium} from './data/journal.mjs';

function DocumentedRules({trade,replay}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const records=useRecords(),{versions,error}=useScanRules(true);
  const prefix='rules-'+reviewKey(trade)+'-';
  const linked=records.entries.filter(r=>r.key.startsWith(prefix));
  const choices=versions?.filter(v=>Date.parse(v.at)<=Date.parse(trade.entryAt))||[];
  const [version,choose]=useState(0),[draft,set]=useState(defaultRules),[source,describe]=useState(''),[message,notify]=useState('');
  const selected=choices.find(v=>v.id===version);
  async function save(){
    try{
      const settings=checkedRules(selected?.rules||draft);
      if(!source.trim())throw Error('Describe the original record supporting these rules.');
      const value={settings:JSON.stringify(settings),version:String(selected?.id||0),saved:selected?.at||'',source:source.trim()};
      if(await records.change(prefix+crypto.randomUUID(),value)){
        describe('');notify('Rule record added. The automated review is unchanged.');
      }
    }catch(e){notify(e.message);}
  }
  return <>
    <p>Record the rules you used from a dated note or playbook. This adds a private, owner-reported version alongside the original checks. Corrections append a new version.</p>
    {linked.map(({key,value,at})=>{
      let rules;
      try{rules=checkedRules(JSON.parse(value.settings));}catch{return <p key={key}>Recorded settings unavailable</p>;}
      const review=reviewTrade(trade,replay.reviewHistory,replay.levels,{id:0,rules});
      return <details key={key}>
        <summary>Documented {journalStamp(at)} {zoneLabel} · {value.version==='0'?'Custom rules':'v'+value.version}</summary>
        <p>{value.source} {value.saved&&'· Profile saved '+journalStamp(value.saved)+' '+zoneLabel}</p>
        <p>{ruleLabel({id:+value.version,rules}).split(' · ').slice(1).join(' · ')}</p>
        <p>Retrospective check with available candles and levels · {review.passed} met · {review.failed} missed · {review.unknown} unknown</p>
        {review.checks.map(c=><p key={c.id}>{c.label} · {c.detail}</p>)}
      </details>;
    })}
    <div className="record-line">
      <label>Entry rule source<select value={version} onChange={e=>choose(+e.target.value)} disabled={records.busy}>
        <option value="0">Enter documented settings</option>
        {choices.map(v=><option key={v.id} value={v.id}>v{v.id} · {journalStamp(v.at)} {zoneLabel}</option>)}
      </select></label>
      {selected?<p>{ruleLabel(selected)}</p>:<>
        {fields.map(([key,label,min,max,step])=><label key={key}>{label}<input type="number" value={draft[key]} min={min} max={max} step={step}
          onChange={e=>set({...draft,[key]:e.target.value===''?'':Number(e.target.value)})}/></label>)}
        {['ema','vwap'].map(key=><label key={key}><span><input type="checkbox" checked={draft[key]} onChange={e=>set({...draft,[key]:e.target.checked})}/> Require {key.toUpperCase()}</span></label>)}
      </>}
      <label>Source or correction reason<input value={source} maxLength={300} onChange={e=>{describe(e.target.value);notify('');}}/></label>
      <button type="button" disabled={records.busy||!source.trim()||version&&!selected} className="button secondary" onClick={save}>Add rule record</button>
    </div>
    {message&&<p role="status">{message}</p>}
    {(error||records.error)&&<p role="alert">{error||records.error}</p>}
  </>;
}

export function TradeEvidence({trade,replay}){
  const [open,toggle]=useState(false);
  const {journalStamp,zoneLabel}=useDisplayTime();
  const rows=(trade.exitAt?['entry','exit']:['entry']).map(side=>{
    const chart=replay[side+'Snapshot'],premium=replay[side+'Premium'];
    return {side,chart,premium,count:Number(!!chart)+Number(!!premium)+Number(!!chart?.known)};
  });
  return <>
    <details className="review-disclosure">
      <summary>Evidence coverage · {rows.reduce((n,r)=>n+r.count,0)} of {rows.length*3} items saved</summary>
      {!replay.symbol&&<p>Choose the exact listing in the chart to check for evidence.</p>}
      {replay.split&&<p>Long hold · the chart shows the entry window. The exit is checked separately.{replay.exitLoading&&' Loading exit history…'}</p>}
      {rows.map(({side,chart,premium})=><div key={side}>
        <strong>{side==='entry'?'Entry':'Exit'} · {journalStamp(trade[side+'At'])} {zoneLabel} · Fill {optionPremium(trade[side+'Price'])}</strong>
        <p>Underlying · {chart?chart.provider+' · '+chart.bars.length+' completed candles through '+journalStamp(chart.through*1000):'No complete pre-fill chart saved'}</p>
        <p>Levels · {chart?.known?'Dated sheet saved before the fill':chart?.levels||'No verified pre-fill sheet saved'}</p>
        <p>Option · {premium?premium.provider+' · '+optionPremium(premium.close)+' at '+journalStamp(premium.end):'No exact one-minute premium close within five minutes before the fill'}</p>
      </div>)}
      <small>Recheck strategy refreshes available underlying history and checks stored option bars. Missing or delayed readings may stay unavailable. The first saved charts are preserved.</small>
    </details>
    <details className="review-disclosure" onToggle={e=>toggle(e.currentTarget.open)}>
      <summary>Document rules used at entry</summary>
      {open&&<DocumentedRules trade={trade} replay={replay}/>}
    </details>
  </>;
}
