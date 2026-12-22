const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
export function orderedRows(rows,columns,filter,sort){
  const term=filter.trim().toLowerCase();
  const visible=term?rows.filter(row=>columns.some(([,read])=>
    read&&String(read(row)??'').toLowerCase().includes(term))):rows;
  const by=columns[sort?.index]?.[1];
  if(!by)return visible;
  return visible.slice().sort((a,b)=>{
    const x=by(a),y=by(b);
    if(x==null||y==null)return Number(x==null)-Number(y==null);
    const result=typeof x==='number'&&typeof y==='number'?x-y:collator.compare(x,y);
    return sort.desc?-result:result;
  });
}
