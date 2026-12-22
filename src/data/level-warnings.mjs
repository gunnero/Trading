import {marketDay} from './calendar.mjs';

// Parse first. Only valid imports can reach the non-blocking review.
export function levelWarnings(text,merged,now=Date.now()){
  const warnings=[];
  if(merged.date>marketDay(now))warnings.push('Future sheet date '+merged.date+' · Check the New York session date.');
  const supplied=new Map([...merged.updated,...merged.added].map(item=>[item.symbol,item]));
  for(const line of text.trim().split(/\r?\n/).slice(1)){
    if(!line.trim())continue;
    const [symbol,,...tokens]=line.split('|').map(item=>item.trim());
    const zones=supplied.get(symbol).zones;
    const duplicate=tokens.filter(t=>t!=='FUT').length-zones.length;
    if(duplicate)warnings.push(symbol+' · '+duplicate+' duplicate zone'+(duplicate===1?'':'s')+' shown once.');
    if(tokens.filter(t=>t==='FUT').length>1)warnings.push(symbol+' · Repeated FUT marker.');
    let furthest=null;
    for(const zone of zones){
      if(furthest&&zone.high>=furthest.low){
        const format=z=>z.type+' '+z.low+'–'+z.high;
        warnings.push(symbol+' · '+format(zone)+(zone.high===furthest.low?' touches ':' overlaps ')+format(furthest));
      }
      if(!furthest||zone.low<furthest.low)furthest=zone;
    }
  }
  return warnings;
}
