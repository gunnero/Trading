export function pairedCloses(a,b,frame){
  if(!a?.day||a.day!==b?.day||a.frame!==frame||b.frame!==frame||!a.key||!b.key||a.key===b.key)return [];
  function closes(data){
    const values=new Map();
    for(const bar of data.candles||[]){
      const price=bar.ohlc?.[1],end=bar.timestamp+parseInt(frame,10)*60;
      if(!bar.partial&&(!bar.date||bar.date===data.day)&&Number.isSafeInteger(bar.timestamp)&&
        !(end>data.observedThrough)&&Number.isFinite(price)&&price>0)values.set(bar.timestamp,price);
    }
    return values;
  }
  const left=closes(a),right=closes(b);
  const times=[...left.keys()].filter(t=>right.has(t)).sort((x,y)=>x-y);
  return times.map(t=>({t,prices:[left.get(t),right.get(t)],
    changes:[left,right].map(values=>100*(values.get(t)/values.get(times[0])-1))}));
}
