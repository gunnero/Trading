import './playbook-review.css';

export function RuleIssues({issues}){
  return issues.map(issue=><p className="desk-ai-warning" key={issue}>{issue}</p>);
}

export function PlaybookReview({report,focusSource}){
  const {summary,rows}=report;
  // Historical conversations may only have the original compact source card.
  if(!summary)return <button type="button" className="text-button" onClick={()=>focusSource(report.id)}>Playbook checks · {report.message}</button>;
  const {conflicts,matched,skipped,issues,subject,manual}=summary;
  const ordered=['conflict','skipped','matched'].flatMap(result=>rows.filter(row=>row.result===result));
  return <details className="desk-rule-results">
    <summary>
      <strong>Playbook checks</strong>
      <span className={conflicts?'desk-ai-warning':''}>{conflicts} {conflicts===1?'conflict':'conflicts'}</span>
      <span>{matched} matched</span>
      <span>{skipped} skipped</span>
      {!!issues.length&&<span className="desk-ai-warning">Incompatible rules</span>}
    </summary>
    <p>{report.source} · {subject}</p>
    <RuleIssues issues={issues}/>
    <ul>
      {ordered.map(({title,detail,result,sourceId,number,record})=><li key={number}>
        <strong className={result==='conflict'?'desk-ai-warning':''}>{title}</strong>
        <span>Line {number} · {detail}</span>
        {sourceId&&<button type="button" className="text-button" onClick={()=>focusSource(sourceId,record)}>
          {sourceId==='setups'?'View setup':sourceId==='contract'?'View contract':'View contract '+'ABCD'[record]}
        </button>}
      </li>)}
      {manual.map(({number,reason,line})=><li key={number}>
        <strong>{reason}</strong>
        <span>Line {number} · {line}</span>
      </li>)}
    </ul>
    {!!manual.length&&<p>Review these lines in Playbook. Only explicit checks in the saved lesson run automatically.</p>}
    {report.limited&&<p>Up to 20 checks run. Only the first 20 additional skipped lines are shown.</p>}
  </details>;
}
