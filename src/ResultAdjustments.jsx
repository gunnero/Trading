import {RecordTable} from './RecordTable';
import {moneyText} from './data/transfers.mjs';

export function BankAdjustments({candidates,review,records}){
  const saved=new Set(records.entries.map(r=>r.key));
  if(!candidates.length&&!review.blocked.length)return null;
  const columns=[['Booked',c=>c.date],['Bank cost or refund',c=>c.label],['Charged',c=>c.original==null?null:Number(c.original),'numeric'],
    ['Signed USD',c=>c.usd===null?null:Number(c.usd),'numeric'],['Adjustment',c=>c.issue||'']];
  return <details>
    <summary>Bank costs &amp; refunds · {review.included.length} applied · {review.blocked.length} blocked</summary>
    <p>Select only payments outside journal results and manual expenses. Shared adjustments affect the combined result only. Refunds increase the result. Dated conversions use the booking date. Installments require a separate MKD settlement.</p>
    {review.blocked.map(r=><p role="alert" key={r.key}>{r.label} · {r.issue}
      <button type="button" className="text-button" disabled={records.busy} onClick={()=>records.change(r.key,null)}>Clear selection</button>
    </p>)}
    <RecordTable label="Reviewed bank expenses" columns={columns} rows={candidates}>
      {c=><tr key={c.key}>
        <td>{c.date||'—'}</td><td>{c.platform} · {c.label}</td>
        <td>{moneyText(c.original??null,c.unit)}</td>
        <td>{moneyText(c.usd,'USD')}{c.unit!=='USD'&&c.usd!==null&&<small> · {c.from} / {c.to} MKD per unit / USD</small>}</td>
        <td>{c.issue||<button type="button" className="text-button" disabled={records.busy}
          onClick={()=>records.change(c.key,saved.has(c.key)?null:{booked:c.date,label:c.label,match:c.match,usd:c.usd,from:c.from,to:c.to})}>
          {saved.has(c.key)?'Remove adjustment':c.refund?'Apply refund':'Deduct cost'}</button>}</td>
      </tr>}
    </RecordTable>
  </details>;
}

export function ForeignCloses({checked,change,input,update,translation,error}){
  return <details>
    <summary>Foreign CFD results · {checked?'Included only with complete dated rates':'Kept separate'}</summary>
    <p>Each Skopje close date uses available NBRM rates in MKD per unit. Translated amounts are rounded to USD cents for each close. A missing rate blocks the combined result when selected.</p>
    <label><input type="checkbox" checked={checked} onChange={e=>change(e.target.checked)}/> Include translated CFD closes</label>
    <label>Supplement missing rates for this review
      <textarea rows={3} maxLength={32000} value={input} placeholder="YYYY-MM-DD,currency,MKD per unit,MKD per USD" onChange={e=>update(e.target.value)}/>
    </label>
    <small>Enter one dated fixing per line. Use only documented rates. These temporary entries never override a complete bank rate.</small>
    {error?<p role="alert">{error}</p>:<>
      <p>{translation.missing} missing · USD subtotal {moneyText(translation.total,'USD')}</p>
      <RecordTable label="CFD translation details" rows={translation.entries} columns={[
        ['Day',r=>r.date],['Ticker',r=>r.symbol],['Result',r=>r.value==null?null:Number(r.value),'numeric'],
        ['MKD rates',r=>r.from],['USD',r=>r.usd==null?null:Number(r.usd),'numeric'],['Source',r=>r.origin]]}>
        {(r,i)=><tr key={i}><td>{r.date}</td><td>{r.symbol}</td><td>{moneyText(r.value,r.currency)}</td>
          <td>{r.from||'—'} / {r.to||'—'}</td><td>{moneyText(r.usd,'USD')}</td><td>{r.origin}</td></tr>}
      </RecordTable>
    </>}
  </details>;
}
