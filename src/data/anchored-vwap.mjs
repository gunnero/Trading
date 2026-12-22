import {validDay} from './calendar.mjs';
import {addDays} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';

export const barSeconds={'2m':120,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400};
function following(day){
  for(let i=1;i<=10;i++){
    const session=tradingDay(addDays(day,i));
    if(session.kind==='unknown')return null;
    if(session.kind==='session')return session;
  }
  return null;
}

// Recompute from actual timestamps and volumes. A missing slot must never
// turn into zero volume, even when a subsequent date is fully populated.
export function anchoredVwap(rows,frame,anchor){
  const first=rows.findIndex(row=>row.timestamp===anchor);
  const step=barSeconds[frame];
  if(first<0||!step||!validDay(rows[first].date))return null;
  let session=tradingDay(rows[first].date),expected=anchor,amount=0,volume=0;
  const values=Array(rows.length).fill(null);
  for(let i=first;i<rows.length;i++){
    const row=rows[i];
    if(session&&row.date!==session.day){
      if(expected!==Date.parse(session.close)/1000)return null;
      session=following(session.day);
      expected=Date.parse(session?.open)/1000;
    }
    if(session?.kind!=='session'||row.date!==session.day||row.timestamp!==expected||
      expected<Date.parse(session.open)/1000||expected>=Date.parse(session.close)/1000||
      !Number.isFinite(row.volume)||row.volume<0)return null;
    const [,close,low,high]=row.ohlc;
    if(![close,low,high].every(Number.isFinite))return null;
    amount+=(high+low+close)/3*row.volume;
    volume+=row.volume;
    if(volume>0)values[i]=amount/volume;
    expected=Math.min(expected+step,Date.parse(session.close)/1000);
  }
  return volume?values:null;
}
