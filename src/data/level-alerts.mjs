import {marketDay} from './calendar.mjs';

export function nearestAlert(instrument,day,reading,now){
  const q=reading?.quote,at=Date.parse(q?.observedAt);
  if(!instrument||instrument.futures||reading?.status!=='ok'||!q?.live||q.provider!=='IBKR'||
    q.sessionType!=='regular'||q.sessionDate!==day||(instrument.sourceDate||day)!==day||
    !(q.price>0)||!Number.isFinite(at)||at<now-30000||at>now+1000||marketDay(at)!==day)return null;
  let best=null;
  for(const zone of instrument.zones){
    if(!['S','D'].includes(zone.type))continue;
    const distance=Math.max(0,zone.low-q.price,q.price-zone.high)/q.price;
    if(distance<=.001&&(!best||distance<best.distance))best={zone,distance,quote:q};
  }
  return best;
}
