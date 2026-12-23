import {spawn} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {marketSession} from '../src/data/market-session.mjs';
import {addObservations} from '../src/data/market-internals.mjs';

const script=fileURLToPath(new URL('./ibkr-internals.py',import.meta.url));
const keys={1:'add',2:'tick',3:'trin'};
const codeOf=message=>Number.isInteger(message.code)&&message.code>0?message.code:null;
const freshMs=90000;

// Price ticks carry local receipt times, not exchange timestamps. Only accept
// fields from a positively identified live mode on the same TWS request.
export function internalState(exchange,day){
  const modes={},issues={},values={};
  const fields={1:{1:'advancing',2:'declining'},2:{4:'tick'},3:{4:'trin'}};
  function ingest(message,now){
    const {request:id}=message;
    if(!Number.isInteger(id)||!Object.hasOwn(keys,id))return;
    if(message.event==='mode'||message.event==='issue'){
      if(message.event==='issue')issues[keys[id]]=codeOf(message)||'unavailable';
      modes[id]=message.event==='mode'?message.mode:null;
      if(modes[id]!==1){
        for(const name of Object.values(fields[id]))delete values[name];
        if(message.event==='mode')issues[keys[id]]='non-live';
      }
      return;
    }
    if(message.event!=='price'||modes[id]!==1||issues[keys[id]])return;
    const key=fields[id][message.tick];
    if(!Number.isInteger(message.tick)||!key)return;
    const {value,received}=message;
    if(!Number.isSafeInteger(received)||received>now+1000||received<now-freshMs||
        received<Date.parse(day.open)||received>Date.parse(day.close)||received<(values[key]?.received||0))return;
    const valid=key==='trin'?Number.isFinite(value)&&value>0&&value<1000000:
      Number.isSafeInteger(value)&&Math.abs(value)<=1000000&&(key==='tick'||value>=0);
    if(valid)values[key]={value,received};
    else delete values[key];
  }
  function read(now){
    const recent=name=>values[name]?.received>=now-freshMs?values[name]:null;
    const up=recent('advancing'),down=recent('declining'),tick=recent('tick'),trin=recent('trin');
    const both=up&&down&&Math.abs(up.received-down.received)<=30000;
    const issuesCount=both?{advancing:up.value,declining:down.value}:null;
    const add=both?up.value-down.value:null;
    const received={tick:tick?.received??null,trin:trin?.received??null,add:both?Math.max(up.received,down.received):null};
    const latest=Math.max(...Object.values(received));
    const point=latest?{source:'IBKR TWS',exchange,sessionDate:day.day,observedAt:new Date(latest).toISOString(),
      received,issuesCount,tick:tick?.value??null,trin:trin?.value??null,add,breadth:null,status:'receiving'}:null;
    return {point,issues:{...issues}};
  }
  return {ingest,read};
}

export function ibkrInternals({
  python=process.env.NODE_ENV==='test'?undefined:process.env.OPENING_BELL_IBKR_MARKET_PYTHON,
  port=process.env.OPENING_BELL_IBKR_MARKET_PORT||'4001',
  clientId=Number(process.env.OPENING_BELL_IBKR_MARKET_CLIENT_ID||71)+8,now=Date.now,launch=spawn,
}={}){
  const enabled=!!python&&isAbsolute(python)&&/^\d{1,5}$/.test(port)&&+port>0&&+port<=65535&&
    Number.isSafeInteger(clientId)&&clientId>0&&clientId<2147483647;
  const feeds=new Map();
  function stop(feed){
    clearTimeout(feed.idle);
    clearTimeout(feed.startup);
    const child=feed.worker;
    feed.worker=null;
    feed.connected=false;
    feed.state=null;
    child?.kill();
  }
  function start(feed,day){
    const worker=launch(python,['-I',script,String(port),String(feed.id),feed.exchange],{
      stdio:['ignore','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'},
    });
    feed.worker=worker;
    feed.state=internalState(feed.exchange,day);
    function fail(){
      if(feed.worker!==worker)return;
      feed.retry=now()+30000;
      stop(feed);
    }
    worker.once('error',fail);
    worker.once('close',fail);
    feed.startup=setTimeout(fail,12000);
    feed.startup.unref();
    let buf='';
    worker.stdout.setEncoding('utf8');
    worker.stdout.on('data',chunk=>{
      if(feed.worker!==worker)return;
      buf+=chunk;
      const lines=buf.split('\n');
      buf=lines.pop();
      if(buf.length>4096)return fail();
      for(const line of lines){
        if(line.length>4096)return fail();
        let message;
        try{message=JSON.parse(line);}catch{continue;}
        const at=now();
        if(message?.event==='disconnected')return fail();
        if(message?.event==='ready'){
          clearTimeout(feed.startup);
          feed.connected=true;
          feed.heartbeat=at;
        }else if(message?.event==='heartbeat')feed.heartbeat=at;
        else if(feed.connected&&message?.event){
          feed.state.ingest(message,at);
          const {issues}=feed.state.read(at);
          feed.issues=Object.keys(issues).length?issues:null;
          if(Object.keys(issues).length===3){
            // Never loop on permission, mapping or delayed-feed errors.
            stop(feed);return;
          }
        }
      }
    });
  }
  function read(exchange){
    if(!enabled||!['NYSE','NASDAQ'].includes(exchange))return {status:'unconfigured'};
    const at=now(),{state,today}=marketSession(at);
    let feed=feeds.get(exchange);
    if(feed&&feed.day!==today.day){stop(feed);feeds.delete(exchange);feed=null;}
    if(state!=='open'){
      if(feed)stop(feed);
      return {status:'closed',history:feed?.history||[]};
    }
    if(!feed){
      feed={exchange,day:today.day,id:clientId+Number(exchange==='NASDAQ'),history:[],retry:0};
      feeds.set(exchange,feed);
    }
    if(feed.connected&&at-feed.heartbeat>45000){stop(feed);feed.retry=at+30000;}
    if(!feed.worker&&feed.issues)return {status:'denied',issues:feed.issues,history:feed.history};
    if(feed.retry>at)return {status:'unavailable',history:feed.history};
    if(!feed.worker){
      feed.issues=null;
      try{start(feed,today);}catch{stop(feed);feed.retry=at+30000;return {status:'unavailable'};}
    }
    clearTimeout(feed.idle);
    feed.idle=setTimeout(()=>stop(feed),Math.min(25000,Math.max(1,Date.parse(today.close)-at)));
    feed.idle.unref();
    const {point,issues}=feed.state.read(at);
    if(point)feed.history=addObservations(feed.history,[point]);
    return {status:point?'receiving':feed.connected?'waiting':'connecting',issues,point,history:feed.history};
  }
  return {read,close(){for(const feed of feeds.values())stop(feed);feeds.clear();}};
}
