// Summarize only explicitly requested IBKR checks. No account identifiers,
// prices, vendor messages or credentials enter the connections dashboard.
const fields=['add','tick','trin'];
const permissions=new Set([354,10089,10090,10091,10167,10168,10186,10187]);
export function exchangeCheck(result,previous,checkedAt){
  const values={};
  const stopped=['closed','unconfigured','unavailable','connecting'];
  const active=!stopped.includes(result.status);
  for(const key of fields){
    const issue=result.issues?.[key];
    values[key]=!active?'unchecked':permissions.has(issue)?'denied':issue==='non-live'?'delayed':
      issue?'unavailable':result.status==='receiving'&&Number.isFinite(result.point?.[key])?'observed':'waiting';
  }
  const states=Object.values(values);
  const total=states.filter(v=>v==='observed').length;
  const state=!active?result.status:total===3?'observed':total?'partial':
    states.includes('denied')?'denied':states.includes('delayed')?'delayed':
    states.includes('unavailable')?'unavailable':'waiting';
  const problem=states.some(s=>['denied','delayed','unavailable'].includes(s))||state==='unavailable';
  return {state,values,checkedAt,lastSuccess:total?result.point.observedAt:previous?.lastSuccess??null,
    lastFailure:problem?checkedAt:previous?.lastFailure??null};
}

export function exchangeSummary(record){
  const count=fields.filter(k=>record?.values?.[k]==='observed').length;
  const entries={
    observed:['Readings received','All three indicators responded at the last check.','good'],
    partial:['Partial',count+' of 3 indicators responded.','warn'],
    denied:['Access denied','TWS reported a permission issue.','warn'],
    delayed:['Delayed mode','Live readings unavailable.','warn'],
    closed:['Market closed','No request outside regular hours.'],
    unconfigured:['Disconnected','TWS market access is not configured.'],
    connecting:['Connecting','Waiting for the TWS connection.'],
    waiting:['Awaiting data','No live reading at the last check.'],
    unavailable:['Unavailable','Unable to verify readings.','warn']
  };
  const [label,message,tone]=Object.hasOwn(entries,record?.state)?entries[record.state]:
    ['Not checked','Open Markets → Participation to request a reading.'];
  return {label,message,tone};
}
