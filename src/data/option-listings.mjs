import {validDay} from './calendar.mjs';
import {chainClock} from './option-chain.mjs';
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

// Reconstruct only public selection fields. The contract key still has to match
// a verified leg in the new IBKR window before any details can be displayed.
export function restoreChain(saved,listings,explicit,now){
  if(!listings.has(saved?.marketKey)||explicit&&explicit!==saved.marketKey)return null;
  const entry=listings.get(saved.marketKey);
  const mode=['Quotes','Greeks','Spread','Custom','Moves'].includes(saved.mode)?saved.mode:'Quotes';
  const frame=['1m','2m','5m','15m'].includes(saved.frame)?saved.frame:'2m';
  const valid=validDay(saved.expiry)&&saved.expiry>=chainClock(now,entry.symbol).first;
  const center=valid&&Number.isFinite(saved.center)&&saved.center>0&&saved.center<100000?saved.center:0;
  const selected=valid&&typeof saved.selected==='string'&&saved.selected.length<=128?saved.selected:'';
  return {view:contractView(saved.marketKey,entry,valid?saved.expiry:'',center),mode,frame,selected};
}
