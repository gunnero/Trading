import {chartableEntry} from './instruments.mjs';
import {quoteKey} from './quotes.mjs';

const primaryFunds=[
  {id:'AMEX:SPY',symbol:'SPY',exchange:'AMEX',group:'FUND'},
  {id:'NASDAQ:QQQ',symbol:'QQQ',exchange:'NASDAQ',group:'FUND'}
];

export function optionListings(watchlist=[]){
  const listings=new Map(primaryFunds.map(e=>[e.symbol,e]));
  for(const e of watchlist){
    if(chartableEntry(e)&&e.id===e.exchange+':'+e.symbol&&!['SPY','QQQ'].includes(e.symbol))listings.set(quoteKey(e),e);
  }
  return listings;
}

export function contractView(key,entry,expiry='',center=0){
  return {symbol:entry.symbol,...(key!==entry.symbol&&{listing:key}),expiry,center};
}
