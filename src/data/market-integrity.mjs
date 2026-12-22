import {validDay} from './calendar.mjs';

const missing=message=>({status:'unavailable',quote:null,message});
export function quoteSnapshot(key,value,now=Date.now()){
  if(value?.status==='unavailable')return {...value,quote:null};
  const q=value?.quote;
  if(!q||!['ok','stale'].includes(value.status)||!Number.isFinite(q.price)||!validDay(q.sessionDate))
    return missing('Incomplete quote. Retrying automatically.');
  const symbol=key.split(':').at(-1);
  if(q.kind==='equity'&&q.providerSymbol?.replaceAll('.','-')!==symbol.replaceAll('.','-'))
    return missing('Quote symbol mismatch. Retrying automatically.');
  const observed=Date.parse(q.observedAt),fetched=Date.parse(value.fetchedAt);
  if(!Number.isFinite(fetched)||fetched>now+60000||q.kind!=='treasury'&&
     (!Number.isFinite(observed)||observed>fetched+60000||observed>now+(q.live?1000:60000)))
    return missing('Conflicting quote times. Check the device clock.');
  if(q.live&&(value.status!=='ok'||now-observed>30000))
    return missing('Live quote expired. Waiting for a new observation.');
  return value;
}

export function chartSnapshot(symbol,frame,data,now=Date.now()){
  if(data?.status==='unavailable')return missing(data.message||'Chart unavailable.');
  if(data?.symbol!==symbol||data.timeframe!==frame||!['ok','stale'].includes(data.status))
    throw Error('Chart identity mismatch.');
  const treasury=symbol==='US2Y';
  const rows=treasury?data.points:data.candles;
  if(!Array.isArray(rows)||!rows.length)throw Error('Empty chart.');
  let last=-Infinity;
  for(const row of rows){
    const at=treasury?Date.parse(row.date):row.timestamp*1000;
    if(!Number.isFinite(at)||at<=last||at>now+60000)throw Error('Invalid chart times.');
    last=at;
    if(treasury){
      if(!validDay(row.date)||!Number.isFinite(row.price))throw Error('Incomplete observation.');
    }else{
      if(!Array.isArray(row.ohlc)||row.ohlc.length!==4||!row.ohlc.every(Number.isFinite))
        throw Error('Incomplete candle.');
      const [open,close,low,high]=row.ohlc;
      if(low>Math.min(open,close)||high<Math.max(open,close))throw Error('Conflicting candle prices.');
    }
  }
  if(data.quote?.live&&quoteSnapshot(symbol,data,now).status!=='ok')throw Error('Inconsistent live chart.');
  return data;
}
