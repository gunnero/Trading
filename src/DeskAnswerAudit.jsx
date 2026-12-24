import {useState} from 'react';
import {figureCoverage} from './data/desk-coverage.mjs';

export function focusEvidence(prefix,sourceId,index){
  const card=document.getElementById(prefix+sourceId);
  const target=Number.isInteger(index)?card?.querySelector('[data-record="'+index+'"]'):null;
  (target||card?.querySelector('a'))?.focus({preventScroll:true});
  (target||card)?.scrollIntoView({block:'nearest'});
}

export function AnswerAudit({data,focusSource,showChart}){
  const [expanded,setExpanded]=useState(false);
  const {answer,sources}=data;
  const {matched,unverified}=figureCoverage(answer);
  const cited=answer?.sourceIds||[];
  const count=sources.reduce((n,source)=>n+(source.rows?.length||0),0);
  const rows=expanded?sources.flatMap(source=>(source.rows||[]).map((row,index)=>({source,row,index}))):[];
  const ordered=cited.length?[...rows.filter(r=>cited.includes(r.source.id)),...rows.filter(r=>!cited.includes(r.source.id))]:rows;
  if(!matched.length&&!unverified.length&&!count)return null;
  return <details className="desk-audit" onToggle={e=>setExpanded(e.currentTarget.open)}>
    <summary>
      {!!matched.length&&<span>{matched.length} checked</span>}
      {!!unverified.length&&<span className="amber">{unverified.length} outside checks</span>}
      {!!count&&<span>Inspect {count} captured {count===1?'record':'records'}</span>}
    </summary>
    {expanded&&<>
      {!!matched.length&&<div>
        <strong>Recalculated or matched at capture</strong>
        {matched.map(check=>{
          const source=sources.find(s=>s.id===check.sourceId);
          const chart=showChart&&check.at&&data.reviewCharts?.find(c=>c.id===source?.id&&c.candles.some(bar=>bar.at===check.at));
          return <div key={check.start} className="desk-audit-row">
            <span>{check.label} = {answer.text.slice(check.start,check.end)}{check.scenario?' · Hypothetical math only':''}
              {check.formula&&<small style={{display:'block'}}>Calculated from {check.formula}</small>}
            </span>
            {chart?<button type="button" className="text-button" onClick={()=>showChart({id:source.id,at:check.at})}>Inspect candle</button>:
              source&&((check.records||[]).length?check.records:[null]).map(index=><button type="button" key={index??'source'} className="text-button"
                onClick={()=>focusSource(source.id,index)}>{index==null?source.title:source.rows[index]?.title||'Record '+(index+1)}</button>)}
          </div>;
        })}
      </div>}
      {!!unverified.length&&<div>
        <strong>Unverified numbers</strong>
        <p>Review these against the captured records. Counts include dates, timeframes and hypothetical inputs. A checked result only covers that specific figure.</p>
        {unverified.slice(0,40).map(hit=><div className="desk-audit-row" key={hit.start}>
          <strong>{hit.value}</strong><span>{hit.context}</span>
        </div>)}
        {unverified.length>40&&<small>Showing the first 40 of {unverified.length} numbers outside the checks.</small>}
      </div>}
      {!!rows.length&&<div>
        <strong>Captured records</strong>
        {cited.length>0&&<p>Cited sources appear first. A source citation may cover several records.</p>}
        {ordered.map(({source,row,index})=><div key={source.id+'-'+index} className="desk-audit-row">
          <span>{source.title}{source.status!=='ok'?' · '+source.status:''}</span>
          <button type="button" className="text-button" onClick={()=>focusSource(source.id,index)}>{row.title||'Record '+(index+1)}</button>
        </div>)}
      </div>}
    </>}
  </details>;
}
