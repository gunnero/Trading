const seconds={'2m':120,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400};

export function chartNotes(candles,frame,listing,provider,setup,observedAt){
  const step=seconds[frame];
  if(!step)return [];
  const notes=new Map();
  const through=Date.parse(observedAt)/1000;
  const complete=row=>row&&!row.partial&&row.timestamp+step<=through;
  const add=(index,label,description)=>notes.set(index,{index,label,description});
  for(let i=10;i<candles.length;i++){
    const bar=candles[i];
    if(!complete(bar)||!Number.isFinite(bar.volume))continue;
    const prior=candles.slice(i-10,i);
    if(prior.some((c,j)=>!complete(c)||c.date!==bar.date||c.timestamp!==bar.timestamp-step*(10-j)||!Number.isFinite(c.volume)))continue;
    const sorted=prior.map(c=>c.volume).sort((a,b)=>a-b);
    const median=(sorted[4]+sorted[5])/2;
    if(median>0&&bar.volume>=2*median)add(i,'V','Volume at least twice the previous ten-bar median');
  }
  if(setup?.key===listing&&setup.provider===provider&&setup.timeframe===frame){
    for(const [end,price,label,description] of [
      [setup.breakAt,setup.breakClose,'B','Closed break'],
      [setup.confirmedAt,setup.confirmClose,'R','Closed retest']
    ]){
      const index=candles.findIndex(row=>row.timestamp+step===end&&row.date===setup.sessionDate&&
        complete(row)&&Number.isFinite(price)&&Math.abs(row.ohlc[1]-price)<.00001);
      if(index>=0)add(index,label,description);
    }
    // The scan can invalidate a setup with a quote. Never call it a candle close.
    if(setup.stage==='invalidated'){
      const instant=Date.parse(setup.quote?.observedAt)/1000;
      const index=candles.findIndex(row=>row.date===setup.sessionDate&&instant>=row.timestamp&&instant<row.timestamp+step);
      if(index>=0&&instant<=through&&instant>=setup.breakAt)add(index,'X','Invalidating quote observed');
    }
  }
  return [...notes.values()].sort((a,b)=>a.index-b.index);
}
