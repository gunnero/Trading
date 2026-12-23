import {appendFileSync,mkdirSync,readFileSync,readdirSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {quoteState} from '../src/data/option-chain.mjs';

const bucket=300000,day=86400000,retention=7*day,age=5000;
const block=at=>Math.floor(at/bucket);
const token=({id,symbol,expiry,right,strike})=>[id,symbol,expiry,right,strike].join('|');

// Disposable time buckets in the private runtime cache. No broker credentials,
// order, execution or account details are stored. Missing coverage is normal.
export function executionReview(directory,now=Date.now,policy){
  let lastWrite=0,lastTrim=0;
  // Encode the window in each new bucket, preserving the original seven-day
  // expiry for recordings captured before the user changes this setting.
  const path=(n,days)=>join(directory,n+(days===7?'':'-'+days+'d')+'.jsonl');
  const windows=new Map();
  function register(n,days){
    if(!windows.has(n))windows.set(n,new Set());
    windows.get(n).add(days);
  }
  function trim(at){
    if(at-lastTrim<3600000)return;
    lastTrim=at;
    mkdirSync(directory,{recursive:true,mode:0o700});
    const files=readdirSync(directory);
    const settings=policy?.read()||{};
    const cap=settings.limitPreviousQuotes===true&&[1,3].includes(settings.quoteDays)?settings.quoteDays:7;
    windows.clear();
    for(const name of files){
      const parts=/^(\d+)(?:-(1|3)d)?\.jsonl$/.exec(name);
      if(!parts)continue;
      const n=Number(parts[1]),days=Number(parts[2]||7);
      if(n<block(at-Math.min(days,cap)*day))unlinkSync(join(directory,name));
      else register(n,days);
    }
  }
  function cleanup(){
    try{trim(now());}catch{lastTrim=0;}
  }
  cleanup();
  const timer=setInterval(cleanup,3600000);
  timer.unref();
  function capture(chain,resolve){
    const at=now();
    if(chain.status!=='ready'||chain.cached||at-lastWrite<1000)return;
    const days=policy?.read().quoteDays??7;
    if(![1,3,7].includes(days))return;
    const samples=[];
    for(const row of chain.contracts||[]){
      if(quoteState(row,chain.clock,at)!=='Live'||row.bidAt>at||row.askAt>at||Math.min(row.bidAt,row.askAt)<at-age)continue;
      const {id}=resolve(row.key);
      if(!Number.isSafeInteger(id)||id<=0)continue;
      samples.push([token({...row,id}),row.bid,row.ask,row.bidAt,row.askAt]);
    }
    if(samples.length){
      appendFileSync(path(block(at),days),JSON.stringify([at,samples])+'\n',{mode:0o600});
      register(block(at),days);
      lastWrite=at;
    }
  }
  function compare(trade,exit){
    const at=Date.parse(exit?trade.exitAt:trade.entryAt);
    const fill=exit?trade.exitPrice:trade.entryPrice;
    if(!Number.isFinite(at)||at<now()-retention||at>now()||!(fill>0)||trade.multiplier!==100||!trade.conId)return null;
    const contract=token({id:trade.conId,symbol:trade.symbol,expiry:trade.expiration,right:trade.optionType==='CALL'?'C':'P',strike:trade.strike});
    const buy=(trade.position==='long')!==exit;
    const current=now();
    let best=null;
    for(let n=block(at);n>=block(at-age);n--)for(const days of windows.get(n)||[]){
      let lines;
      try{lines=readFileSync(path(n,days),'utf8').trim().split('\n');}
      catch(error){if(error.code==='ENOENT')continue;throw error;}
      for(let i=lines.length-1;i>=0;i--){
        const [observed,rows]=JSON.parse(lines[i]);
        if(observed>=at||observed<at-age||observed<current-days*day||observed<=best?.observed)continue;
        const sample=rows.find(([k])=>k===contract);
        if(!sample)continue;
        const [,bid,ask,bidAt,askAt]=sample;
        if(!(bid>0&&ask>=bid&&Math.min(bidAt,askAt)>=at-age&&Math.max(bidAt,askAt)<=observed))continue;
        const mid=(bid+ask)/2;
        // Positive means a higher cost for a buy or lower proceeds for a sale.
        const cost=(buy?1:-1)*(fill-mid)*trade.quantity*trade.multiplier;
        best={observed,bid,ask,bidAt,askAt,mid,fill,buy,cost:+cost.toFixed(6),quantity:trade.quantity};
        break;
      }
    }
    return best;
  }
  async function entrySpreads(trades){
    const eligible=trades.filter(t=>t.exitAt&&Date.parse(t.entryAt)>=now()-retention)
      .sort((a,b)=>Date.parse(b.entryAt)-Date.parse(a.entryAt));
    const spreads=[];
    for(const trade of eligible.slice(0,200)){
      const sample=compare(trade,false);
      if(sample){
        const close=compare(trade,true);
        spreads.push({id:trade.id,percent:100*(sample.ask-sample.bid)/sample.mid,
          entryCost:sample.cost,exitCost:close?.cost??null});
      }
      await new Promise(resolve=>setImmediate(resolve));
    }
    return {spreads,truncated:eligible.length>200};
  }
  return {capture,entrySpreads,review:t=>({id:t.id,entryAt:t.entryAt,exitAt:t.exitAt,entry:compare(t,false),exit:compare(t,true)}),
    close(){clearInterval(timer);}};
}
