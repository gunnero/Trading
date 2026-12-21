export function openingRanges(session){
  return [5,15,30].flatMap(minutes=>{
    const n=minutes/5,bars=session?.bars.slice(0,n);
    if(bars?.length!==n)return [];
    return [{minutes,start:bars.at(-1).end,end:session.close,
      high:Math.max(...bars.map(b=>b.ohlc[3])),low:Math.min(...bars.map(b=>b.ohlc[2]))}];
  });
}

export function openingBreak(session,range,armedAt,now){
  const current=session?.bars.at(-1),previous=session?.bars.at(-2);
  if(!range||!previous||!armedAt||current.end<=range.start||current.end*1000<=armedAt||
    now<current.end*1000||now-current.end*1000>120000||previous.end!==current.timestamp)return null;
  const close=current.ohlc[1],last=previous.ohlc[1];
  const side=last<=range.high&&close>range.high?'above':last>=range.low&&close<range.low?'below':null;
  return side&&{at:current.end*1000,close,side};
}
