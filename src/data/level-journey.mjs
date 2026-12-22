// Use the source interval's closed bars. A returning wick alone never changes
// a role. These events describe the zone, independent of any strategy filter.
export function levelJourney(zone,bars){
  const events=[];
  let role=zone.type,lastBreak=null,lastEnd=null,waiting=false;
  for(const bar of [...bars].sort((a,b)=>a.end-b.end)){
    if(!bar.closed||!Number.isFinite(bar.end)||!Number.isFinite(bar.close)||bar.end===lastEnd)continue;
    lastEnd=bar.end;
    const {low,high,close}=bar;
    const range=Number.isFinite(high)&&Number.isFinite(low)&&high>=close&&low<=close;
    const touched=range&&low<=zone.high&&high>=zone.low;
    const broken=role==='S'&&close>zone.high||role==='D'&&close<zone.low;
    const held=role==='S'&&close<zone.low||role==='D'&&close>zone.high;
    const event={at:bar.end,day:bar.sessionDate,close,role,range,touched,broken,held};
    if(broken){
      role=role==='S'?'D':'S';
      events.push({...event,next:role,invalidates:lastBreak,kind:'break'});
      lastBreak=bar.end;waiting=true;
    }else if(touched&&held&&waiting){
      events.push({...event,kind:'retest',breakAt:lastBreak});
      waiting=false;
    }else if(touched)events.push({...event,kind:held?'rejection':'touch'});
  }
  return events;
}

export function interactionCounts(events){
  const counts={touches:0,rejections:0,breaks:0,retests:0};
  for(const event of events){
    if(event.touched)counts.touches++;
    if(event.held&&event.touched)counts.rejections++;
    if(event.broken)counts.breaks++;
    if(event.kind==='retest')counts.retests++;
  }
  return counts;
}

export function replayDay(instrument,bars,date){
  const history=bars.filter(bar=>bar.closed&&bar.sessionDate>=instrument.sourceDate&&bar.sessionDate<=date);
  if(!history.some(bar=>bar.sessionDate===date))return null;
  return instrument.zones.map(zone=>{
    const events=levelJourney(zone,history).filter(event=>event.day===date);
    return {zone,...interactionCounts(events),failures:events.filter(event=>event.invalidates).length};
  });
}
