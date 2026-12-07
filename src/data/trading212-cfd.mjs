import {duration,journalDrawdown,localStamp} from './journal.mjs';

export function cfdReplayTrade(fields){
  const entryAt=Date.parse(fields['Date opened (UTC)']?.replace(' ','T'));
  const exitAt=Date.parse(fields['Date closed (UTC)']?.replace(' ','T'));
  const entryText=fields['Average price (instrument currency)'],exitText=fields['Close price (instrument currency)'];
  const entryPrice=Number(entryText),exitPrice=Number(exitText);
  const currency=fields['Instrument currency'],direction=fields.Direction;
  if(![entryAt,exitAt,entryPrice,exitPrice].every(Number.isFinite)||exitAt<entryAt||entryPrice<=0||exitPrice<=0||
    !/^[A-Z]{3}$/.test(currency)||!['Buy','Sell'].includes(direction))return null;
  return {symbol:fields.Symbol,name:fields.Instrument,currency,entryAt:new Date(entryAt).toISOString(),exitAt:new Date(exitAt).toISOString(),
    entryPrice,exitPrice,entryText,exitText,position:direction==='Buy'?'long':'short'};
}

export function cfdFillPrice(trade,kind){
  const value=kind==='entry'?trade.entryText:trade.exitText;
  return `${value.includes('.')?value.replace(/0+$/,'').replace(/\.$/,''):value} ${trade.currency}`;
}

export function cfdDaily(closes){
  const days=new Map();
  let total=0;
  for(const {date,result} of closes){
    const day=days.get(date)||{date,result:0,count:0};
    day.result+=result;
    day.count++;
    days.set(date,day);
    total+=result;
  }
  return {closed:closes.length,reported:closes.length?total/100:null,
    series:[...days.values()].map(({date,result,count})=>({date,reported:result/100,count}))};
}

// The export supplies reported P/L in account-currency cents, including any
// position charges reflected in Total result. No price-based P/L is inferred.
export function cfdPerformance(closes){
  const daily=cfdDaily(closes),exits=[],entries=[],holds=[];
  let cumulative=0,winAmount=0,lossAmount=0,wins=0,losses=0;
  for(const close of closes){
    const {result,opened,at,symbol}=close;
    cumulative+=result;
    if(result>0){wins++;winAmount+=result;}
    if(result<0){losses++;lossAmount-=result;}
    exits.push({at:new Date(at).toISOString(),cumulative:cumulative/100});
    const stamp=localStamp(opened),seconds=(at-opened)/1000;
    entries.push({x:Number(stamp.slice(11,13))*60+Number(stamp.slice(14,16)),y:result/100,name:`${symbol} · ${stamp.replace('T',' ')} Skopje`});
    holds.push({x:seconds,y:result/100,name:`${symbol} · held ${duration(seconds)}`});
  }
  const {closed,series}=daily,winsByDay=series.filter(day=>day.reported>0).length;
  const lossesByDay=series.filter(day=>day.reported<0).length;
  const drawdown=closed?[{x:'Start',y:0},...journalDrawdown(exits,'reported')]:[];
  return {...daily,wins,losses,flat:closed-wins-losses,
    winRate:closed?wins/closed*100:null,profitFactor:lossAmount?winAmount/lossAmount:null,
    winsByDay,lossesByDay,flatByDay:series.length-winsByDay-lossesByDay,
    dayWinRate:series.length?winsByDay/series.length*100:null,
    avgWin:wins?winAmount/wins/100:null,avgLoss:losses?-lossAmount/losses/100:null,
    exits,entries,holds,drawdown};
}
