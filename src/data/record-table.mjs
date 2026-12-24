const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const readable=value=>typeof value==='number'&&!Number.isFinite(value)?null:value;
export function orderedRows(rows,columns,filter,sort){
  const term=filter.trim().toLowerCase();
  // Accept grouping separators copied from a numeric cell without changing
  // identifiers or exposing values that a column has explicitly masked.
  const numericTerm=/^[−-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(term)?
    term.replaceAll(',','').replace('−','-'):term.replace('−','-');
  const exact=/^-?\d+\.\d+$/.test(numericTerm)?Number(numericTerm):null;
  const visible=term?rows.filter(row=>columns.some(([,read])=>{
    if(!read)return false;
    const value=readable(read(row));
    return typeof value==='number'?value===exact||String(value).includes(numericTerm):String(value??'').toLowerCase().includes(term);
  })):rows;
  const by=columns[sort?.index]?.[1];
  if(!by)return visible;
  return visible.slice().sort((a,b)=>{
    const x=readable(by(a)),y=readable(by(b));
    if(x==null||y==null)return Number(x==null)-Number(y==null);
    const result=typeof x==='number'&&typeof y==='number'?x-y:collator.compare(x,y);
    return sort.desc?-result:result;
  });
}
