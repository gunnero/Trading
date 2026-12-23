import {marketDay} from '../src/data/calendar.mjs';
import {reviewTrade,tradeLevelContext,reviewIdentity} from '../src/data/journal-review.mjs';

// Snapshot only a completed, recent trade bar from the saved exact contract.
// No data request, quotation estimate or reconstruction from the underlying.
export function archivePremium(db,trade,when){
  const fill=Date.parse(when),day=marketDay(fill);
  const contract={symbol:trade.symbol,expiration:trade.expiration.replaceAll('-',''),strike:trade.strike,
    right:trade.optionType==='CALL'?'C':'P',multiplier:trade.multiplier};
  const id=Number(trade.conId);
  const ibkr=Number.isInteger(id)&&id>0?{...contract,conId:id}:contract;
  const get=db.prepare('SELECT fetched_at,bars FROM option_chart_history WHERE contract=? AND day=?');
  let result=null;
  for(const [provider,key] of [['IBKR',ibkr],['Massive',['Massive',contract]]]){
    const row=get.get(JSON.stringify(key),day);
    if(!row)continue;
    const bars=JSON.parse(row.bars);
    for(const [stamp,o,c,l,h,v] of bars){
      const end=(stamp+60)*1000;
      if(!Number.isSafeInteger(stamp)||stamp%60||end>fill||end>row.fetched_at||
        fill-end>300000||marketDay(stamp*1000)!==day||result&&end<=result.end||
        ![o,c,l,h,v].every(n=>Number.isFinite(n)&&n>0)||l>Math.min(o,c)||h<Math.max(o,c))continue;
      result={provider,end,close:c,volume:v,fetchedAt:row.fetched_at};
    }
  }
  return result;
}

export function fillKey(trade,listing,side){
  return JSON.stringify([reviewIdentity(trade,listing),side,trade[side+'At'],trade[side+'Price'],trade.multiplier,trade.conId??null,trade[side+'ExecutionId']??null]);
}

export function fillEvidence(db,store,prior,keep){
  return (trade,listing,history,data,ruleVersion)=>{
    const extra={};
    for(const side of trade.exitAt?['entry','exit']:['entry']){
      const when=trade[side+'At'],day=marketDay(when);
      const key=fillKey(trade,listing,side);
      const priceKey='price:'+key;
      let premium=prior.get(priceKey)?.data;
      if(!premium){
        try{
          const found=archivePremium(db,trade,when);
          if(found){premium=JSON.stringify(found);keep.run(priceKey,premium);}
        }catch{/* Missing or incomplete option archives do not block chart review. */}
      }
      if(premium)extra[side+'Premium']=JSON.parse(premium);
      if(side!=='exit')continue;
      const chartKey='exit:'+key;
      const stored=prior.get(chartKey);
      if(stored){extra.exitSnapshot=JSON.parse(stored.data);continue;}
      if(history.status!=='ok'||history.symbol!==listing||history.timeframe!=='2m'||!history.candles?.some(b=>b.sessionDate===day))continue;
      const exit={...trade,entryAt:when};
      const levels=tradeLevelContext(exit,data,store.archive.history(day));
      // Assess the original direction at exit using entry settings. These are
      // contextual readings, never a grade for an exit or a claim of intent.
      const result=reviewTrade(exit,history,levels,ruleVersion);
      if(!result.through||!result.reference)continue;
      const bars=history.candles.filter(c=>c.sessionDate===day&&c.complete===true&&!c.partial&&c.end<=result.through&&c.ohlc?.length===4&&c.ohlc.every(Number.isFinite))
        .sort((a,b)=>a.end-b.end).slice(-45).map(c=>[c.end,...c.ohlc]);
      if(!bars.length||bars.at(-1)[0]!==result.through)continue;
      const snapshot={listing,provider:history.provider,bars,ruleVersion,through:result.through,savedAt:new Date().toISOString(),
        reference:result.reference,zone:result.pattern?.zone??null,
        headline:'Original direction at exit · '+(result.pattern?.stage||'No verified pattern'),
        levels:levels.message,known:levels.knownAtEntry===true};
      keep.run(chartKey,JSON.stringify(snapshot));
      extra.exitSnapshot=snapshot;
    }
    return extra;
  };
}
