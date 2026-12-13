import {chainClock} from '../src/data/option-chain.mjs';
import {freshWindow,pairedInterest,wallExpiries} from '../src/data/option-walls.mjs';

const symbols=['SPY','QQQ'];
const empty=()=>({dates:[],windows:{},errors:{}});
const initial=()=>({SPY:empty(),QQQ:empty()});

// Advance one bounded read-only window at a time, shared by all visible
// Overview tabs. No polling or additional TWS client when the desk is idle.
export function createWallScan(feed,now){
  let cache=initial(),period='',queue=[],next=0,readySince=null;
  function read(){
    const at=now(),clock=chainClock(at),key=[clock.today,clock.first,clock.open].join('/');
    if(key!==period){
      cache=initial(); period=key; queue=[]; next=0; readySince=null;
    }
    const result=(status,message)=>({status,message,serverTime:at,cache,
      active:queue[0]||null,poll:status==='scanning'?2000:15000});
    if(at<next)return result('ready');
    if(!queue.length){
      queue=symbols.map(symbol=>({symbol,expiry:''}));
    }
    const {symbol,expiry}=queue[0],entry=cache[symbol];
    const data=feed.read({symbol,expiry,center:0},false,true);
    if(['other','disabled','offline'].includes(data.status)){
      readySince=null;
      return result(data.status,data.status==='other'?'Options Chain is in use. Scanning resumes when it closes.':data.message);
    }
    if(data.status==='loading')return result('scanning');
    const matches=data.symbol===symbol&&(!expiry||data.expiry===expiry);
    const snapshot=matches?pairedInterest(data,symbol,at):null;
    if(data.status==='ready'&&(!snapshot||snapshot.count<snapshot.total)){
      readySince??=at;
      if(at-readySince<6000)return result('scanning');
    }
    readySince=null;
    queue.shift();
    if(!expiry&&matches&&data.dates?.length){
      entry.dates=data.dates;
      const wanted=new Set(Object.values(wallExpiries(data.dates,at)).filter(Boolean));
      for(const date of wanted){
        if(date!==data.expiry)queue.push({symbol,expiry:date});
      }
      for(const date of Object.keys(entry.windows)){
        if(!wanted.has(date))delete entry.windows[date];
      }
      entry.errors={};
    }
    const date=expiry||data.expiry;
    if(snapshot&&entry.dates.includes(date)){
      const previous=entry.windows[date];
      for(const wall of snapshot.walls){
        const prior=freshWindow(previous,symbol,date,at)&&previous.walls.find(w=>w.side===wall.side&&w.strike===wall.strike);
        wall.since=prior?.since??at;
      }
      entry.windows[date]=snapshot;
      delete entry.errors[date];
    }else{
      entry.errors[date||'listing']=data.message||'No recent paired open interest from TWS.';
    }
    if(!queue.length)next=at+120000;
    return result(queue.length?'scanning':'ready');
  }
  return {read};
}
