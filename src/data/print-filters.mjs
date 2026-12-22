const ny=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
export function filtered(rows,filters){
  return rows.filter(row=>{
    if(filters.from||filters.until){
      if(!Number.isFinite(row.at))return false;
      const time=ny.format(row.at);
      if(filters.from&&time<filters.from||filters.until&&time>filters.until)return false;
    }
    return (!filters.side||row.right===filters.side)&&(!filters.expiry||row.expiry===filters.expiry)&&
      (!filters.strike||row.strike===Number(filters.strike))&&(!filters.premium||row.premium>=Number(filters.premium))&&
      (!filters.size||row.size>=Number(filters.size))&&(!filters.tag||row.execution?.includes(filters.tag))&&
      (!filters.share||row.volume>0&&row.size*100>=Number(filters.share)*row.volume);
  });
}
