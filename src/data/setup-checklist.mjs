import {liquidityFlags,quoteState} from './option-chain.mjs';
import {tradingDay} from './market-session.mjs';
import {marketDay} from './calendar.mjs';

export function setupChecklist(setup,leg,clock,now){
  const today=marketDay(now),session=tradingDay(today);
  const regular=now>=Date.parse(session.open)&&now<Date.parse(session.close);
  const age=now-Date.parse(setup.fetchedAt);
  const ready=regular&&today===setup.sessionDate&&today===setup.levelDate&&age>=-5000&&age<=120000&&
    Number.isFinite(setup.through)&&setup.through*1000<=now;
  const failed=['expired','invalidated'].includes(setup.stage);
  const result=(name,pass,good='Pass',bad='Fail',pending='Waiting')=>
    ({name,tone:pass==null?'pending':pass?'pass':'fail',label:pass==null?pending:pass?good:bad});
  const state=quoteState(leg,clock,now);
  const flags=liquidityFlags(leg,clock,now);
  const volume=state==='Live'&&Number.isSafeInteger(leg.volume)&&leg.volume>=0&&
    Number.isFinite(leg.volumeAt)&&now-leg.volumeAt<=300000&&now-leg.volumeAt>=-1000?leg.volume:null;
  const indicator=name=>ready&&!failed?setup.checks?.find(c=>c.name===name)?.passed:null;
  const direction=ready&&setup.direction;
  return [
    result('Break',!ready?null:failed?false:setup.breakAt?true:null,
      direction==='bullish'?'Bullish':'Bearish',setup.stage==='expired'?'Expired':'Invalidated'),
    result('Retest',!ready?null:failed?false:setup.confirmedAt&&setup.evidence?.candleStage==='confirmed'&&
      setup.evidence.quoteOnBreakSide?true:null,'Closed','Ended',setup.stage==='retesting'?'Retesting':'Waiting'),
    result('EMA 9 / 21',indicator('9 / 21 EMA')),
    result('VWAP',indicator('Session VWAP')),
    result('Contract vol.',volume===null?null:volume>=100,volume?.toLocaleString('en-US'),volume+' · Low',leg?'Waiting':'Select leg'),
    result('Liquidity',!flags?null:flags.flags.length?false:flags.complete?true:null,
      'Pass',flags?.flags[0],!leg?'Select leg':state==='Live'?'Partial':state)
  ];
}
