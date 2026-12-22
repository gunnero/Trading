import {marketDay,addDays} from './calendar.mjs';

// Count days rather than lots. Partial exits and duplicate imports on one
// session cannot by themselves establish a recurring mistake.
export function patternHistory(trades,leg,now){
  const day=marketDay(now),from=addDays(day,-30);
  const groups=new Map();
  for(const t of trades){
    if(t.symbol!==leg.symbol||t.optionType!==(leg.right==='C'?'CALL':'PUT')||
      !t.account||!t.firm||!['long','short'].includes(t.position)||!t.exitAt)continue;
    const entry=Date.parse(t.entryAt),exit=Date.parse(t.exitAt);
    if(!Number.isFinite(entry)||!(exit>=entry&&exit<now))continue;
    const date=marketDay(entry);
    if(date<from||date>=day)continue;
    const key=JSON.stringify([t.firm,t.account,t.position]);
    if(!groups.has(key))groups.set(key,{firm:t.firm,account:t.account,side:t.position,dates:{}});
    const dates=groups.get(key).dates;
    for(const check of ['break','retest','ema','vwap']){
      if(t.review?.[check]===false)(dates[check]??=new Set()).add(date);
    }
    for(const tag of ['Early entry','Chased entry']){
      if(t.tags?.includes(tag))(dates[tag]??=new Set()).add(date);
    }
  }
  const history=[];
  for(const {dates,...group} of groups.values()){
    for(const [check,days] of Object.entries(dates)){
      if(days.size>=2)history.push({...group,check,count:days.size});
    }
  }
  return {day,history};
}

export function personalReminders(profile,checks,setup,day,basis){
  if(profile?.day!==day||setup.provider!=='IBKR'||setup.timeframe!=='2m'||setup.liveFallback||setup.stage==='indicators-unavailable')return [];
  const [br,retest,ema,vwap]=checks;
  const waiting=br.tone==='pass'&&['waiting-retest','retesting'].includes(setup.evidence?.candleStage);
  const current={
    break:br.tone==='fail'?'Break expired or invalidated':null,
    retest:waiting?'Retest still pending':retest.tone==='fail'?'Retest ended':null,
    ema:ema.tone==='fail'?'EMA check failed':null,
    vwap:vwap.tone==='fail'?'VWAP check failed':null,
    'Early entry':waiting?'Retest still pending':null,
    'Chased entry':br.tone==='pass'&&setup.stage==='extended'?'Price extended beyond the setup range':null
  };
  return profile.history.filter(h=>current[h.check]&&(!basis||h.side===basis.side)&&
    (!basis?.account||(h.firm==='IBKR'&&h.account===basis.account)))
    .map(h=>({...h,message:current[h.check]}));
}
