import {optionIdentity} from '../src/data/model-premiums.mjs';
import {execFile} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {marketDay,addDays} from '../src/data/calendar.mjs';
import {exchangeInstant} from '../src/data/market-session.mjs';
import {massiveMessage} from './massive-option-history.mjs';

const frames={'1m':60,'2m':120,'5m':300,'15m':900};
const messages={
  disabled:'The Mac TWS connection is not configured.',
  offline:'Mac TWS is unavailable. Reconnect it and retry.',
  expired:'IBKR cannot retrieve expired option history. This contract has no saved candles for these dates.',
  entitlement:'IBKR did not grant history access for this option. Check your live options data permissions.',
  ambiguous:'IBKR returned multiple matches for the saved contract.',
  contract:'IBKR could not verify this exact option contract.',
  empty:'IBKR returned no traded option candles for these dates.',
  busy:'Another option history request is running. Try again shortly.',
  unavailable:'IBKR option history is temporarily unavailable.',
};
const unavailable=reason=>({status:'unavailable',reason,provider:'IBKR',message:messages[reason]||messages.unavailable});

function loadOptionHistory(query,{python,port,clientId}){
  const script=fileURLToPath(new URL('./ibkr-option-history.py',import.meta.url));
  return new Promise(resolve=>{
    execFile(python,['-I',script,String(port),String(clientId),JSON.stringify(query)],{
      timeout:24_000,maxBuffer:5_000_000,env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'},
    },(error,stdout)=>{
      if(error){resolve({status:'offline'});return;}
      try{resolve(JSON.parse(stdout));}catch{resolve({status:'unavailable'});}
    });
  });
}

function optionCandles(records,frame,observedThrough){
  const step=frames[frame],candles=new Map();
  for(const record of records){
    const through=Math.min(observedThrough,Math.floor(record.fetchedAt/1000));
    for(const [at,open,close,low,high,volume] of record.bars){
      const timestamp=Math.floor(at/step)*step;
      const end=timestamp+step;
      const current=candles.get(timestamp);
      if(current){
        current.ohlc[1]=close;
        current.ohlc[2]=Math.min(current.ohlc[2],low);
        current.ohlc[3]=Math.max(current.ohlc[3],high);
        current.volume+=volume;
      }else{
        candles.set(timestamp,{timestamp,end,date:record.day,ohlc:[open,close,low,high],volume,partial:end>through,observedThrough:through});
      }
    }
  }
  return [...candles.values()];
}

function tradeWindow(trade,today){
  if(!trade?.entryAt||!trade.expiration)return null;
  const from=marketDay(trade.entryAt),to=trade.exitAt?marketDay(trade.exitAt):[today,trade.expiration].sort()[0];
  const days=Math.round((Date.parse(to)-Date.parse(from))/86_400_000)+1;
  if(!Number.isInteger(days)||days<1||to>today||from>trade.expiration)return null;
  const conId=Number(trade.conId);
  const contract={symbol:trade.symbol,expiration:trade.expiration.replaceAll('-',''),strike:trade.strike,
    right:trade.optionType==='CALL'?'C':'P',multiplier:trade.multiplier,
    ...(Number.isInteger(conId)&&conId>0&&conId<=2147483647&&{conId})};
  const key=JSON.stringify(contract);
  return {from,to,days,contract,key,scope:JSON.stringify([key,from,to])};
}

export function createOptionHistory({db,readTrades,massive,background=false,now=Date.now,load,
  python=process.env.NODE_ENV==='test'?undefined:process.env.OPENING_BELL_IBKR_MARKET_PYTHON,
  port=process.env.OPENING_BELL_IBKR_MARKET_PORT||4001,
  clientId=Number(process.env.OPENING_BELL_IBKR_MARKET_CLIENT_ID||71)+1}={}){
  const enabled=!!load||(typeof python==='string'&&isAbsolute(python)&&/^\d+$/.test(port)&&+port>=1024&&+port<=65535&&Number.isInteger(clientId)&&clientId>1&&clientId<=2147483647);
  const request=load||((query)=>loadOptionHistory(query,{python,port,clientId}));
  db.exec(`CREATE TABLE IF NOT EXISTS option_chart_history (
    contract TEXT NOT NULL, day TEXT NOT NULL, fetched_at INTEGER NOT NULL, bars TEXT NOT NULL,
    PRIMARY KEY(contract,day)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS massive_option_coverage (
    scope TEXT PRIMARY KEY, has_data INTEGER NOT NULL, checked_at INTEGER NOT NULL
  ) STRICT`);
  const select=db.prepare('SELECT day,fetched_at,bars FROM option_chart_history WHERE contract=? AND day BETWEEN ? AND ? ORDER BY day');
  const put=db.prepare(`INSERT INTO option_chart_history VALUES (?,?,?,?)
    ON CONFLICT(contract,day) DO UPDATE SET fetched_at=excluded.fetched_at,bars=excluded.bars`);
  const trim=db.prepare('DELETE FROM option_chart_history WHERE rowid IN (SELECT rowid FROM option_chart_history ORDER BY fetched_at DESC,rowid DESC LIMIT -1 OFFSET 2000)');
  const coverage=db.prepare('SELECT has_data,checked_at FROM massive_option_coverage WHERE scope=?');
  const cover=db.prepare('INSERT OR REPLACE INTO massive_option_coverage VALUES(?,?,?)');
  const trimCoverage=db.prepare('DELETE FROM massive_option_coverage WHERE rowid IN (SELECT rowid FROM massive_option_coverage ORDER BY checked_at DESC,rowid DESC LIMIT -1 OFFSET 2000)');
  let pending=null,closed=false;
  const recent=new Map();
  const archivePending=new Map(),archiveRetry=new Map();

  function chart(records,frame,status,provider,message){
    const fetchedAt=Math.max(...records.map(row=>row.fetchedAt)),observedThrough=Math.floor(Math.min(now(),fetchedAt)/1000);
    return {status,provider,fetchedAt:new Date(fetchedAt).toISOString(),observedThrough,
      candles:optionCandles(records,frame,observedThrough),...(message&&{message})};
  }

  const recordsFor=(key,from,to)=>select.all(key,from,to).map(({day,fetched_at,bars})=>({day,fetchedAt:fetched_at,bars:JSON.parse(bars)}));

  async function readIbkr(trade,frame,window,today,clock){
    const {from,to,days,key,scope}=window;
    function result(status,reason){
      const records=recordsFor(key,from,to);
      return records.length?chart(records,frame,status,'IBKR',status==='stale'&&reason?messages[reason]:null):
        unavailable(reason||'empty');
    }
    if(trade.expiration<today)return result('archived','expired');
    if(days>31)return result('stale','unavailable');
    if(!enabled||closed)return result('stale','disabled');
    // Foreground requests can wait for a background capture without displaying a spurious outage.
    if(pending?.background&&pending.scope!==scope){
      await pending.work;
      if(closed)return result('stale','disabled');
    }
    const last=recent.get(scope);
    if(last&&clock<last.retryAt)return result(last.reason?'stale':'ok',last.reason);
    if(pending&&pending.scope!==scope)return result('stale','busy');
    if(!pending)start(window,today,false);
    const reason=await pending.work;
    return closed?unavailable('disabled'):result(reason?'stale':'ok',reason);
  }

  async function read(trade,frame){
    const clock=now(),today=marketDay(clock),window=tradeWindow(trade,today);
    if(!window)return {...unavailable('unavailable'),message:'The saved execution dates cannot be used to load option history.'};
    const ibkr=await readIbkr(trade,frame,window,today,clock);
    if(!massive||closed||ibkr.status==='ok')return ibkr;
    const {from,contract}=window;
    const lastTradingDate=[window.to,trade.expiration].sort()[0];
    const to=lastTradingDate<today?lastTradingDate:addDays(today,-1);
    const source='Massive';
    function fallback(reason){
      if(ibkr.candles?.length)return ibkr;
      return {status:'unavailable',provider:source,reason,message:massiveMessage(reason)};
    }
    if(to<from)return ibkr;
    if(!massive.configured())return fallback('archive-disconnected');
    const {conId,...identity}=contract;
    const key=JSON.stringify([source,identity]),scope=JSON.stringify([key,from,to]);
    // Split long holds so each request stays below the archive's base-bar limit.
    const missing=()=>{
      const ranges=[];
      for(let first=from;first<=to;first=addDays(first,45)){
        const last=[to,addDays(first,44)].sort()[0],part=JSON.stringify([key,first,last]);
        const found=coverage.get(part);
        if(!found||(found.has_data?!select.get(key,first,last):clock-found.checked_at>86_400_000))ranges.push({first,last,part});
      }
      return ranges;
    };
    const archivedChart=(rows,unfinished)=>chart(rows,frame,unfinished?'stale':'archived',source,unfinished?
      'Part of this trade’s history is available. Refresh to load the rest.':
      window.to===today?`Massive history through ${to}. Today's candles depend on IBKR until the archive updates.`:null);
    const ranges=missing(),saved=recordsFor(key,from,to);
    if(!ranges.length)return saved.length?archivedChart(saved,false):fallback('archive-empty');
    const delay=archiveRetry.get(scope);
    if(delay&&clock<delay.until)return saved.length?archivedChart(saved,true):fallback(delay.reason);
    if(!archivePending.has(scope)){
      const work=(async()=>{
        for(const {first,last,part} of ranges.slice(0,2)){
          const result=await massive.load(identity,from,first,last);
          if(closed||!massive.configured())return 'archive-disconnected';
          const count=storeBars(key,first,last,result,now());
          if(count||result.status==='archive-empty'){
            cover.run(part,count?1:0,now());
            trimCoverage.run();
          }else{
            const reason=result.status==='ok'?'archive-unavailable':result.status;
            if(archiveRetry.size>=256)archiveRetry.delete(archiveRetry.keys().next().value);
            archiveRetry.set(scope,{reason,until:now()+60_000});
            return reason;
          }
        }
        return null;
      })().finally(()=>archivePending.delete(scope));
      archivePending.set(scope,work);
    }
    const reason=await archivePending.get(scope);
    if(closed||!massive.configured())return fallback('archive-disconnected');
    const rows=recordsFor(key,from,to);
    return rows.length?archivedChart(rows,missing().length>0):fallback(reason||'archive-empty');
  }

  function storeBars(key,from,to,result,at){
    if(result?.status!=='ok'||!Array.isArray(result.bars))return 0;
    const rowsByDay=new Map();
    for(const row of result.bars){
      if(!Array.isArray(row)||row.length!==6)continue;
      const [stamp,open,close,low,high,volume]=row;
      if(!Number.isSafeInteger(stamp)||stamp%60||stamp<=0||stamp*1000>at||
        ![open,close,low,high,volume].every(value=>Number.isFinite(value)&&value>0)||
        low>Math.min(open,close)||high<Math.max(open,close))continue;
      const day=marketDay(stamp*1000);
      if(day<from||day>to)continue;
      if(!rowsByDay.has(day))rowsByDay.set(day,new Map());
      rowsByDay.get(day).set(stamp,row);
    }
    if(rowsByDay.size){
      db.exec('BEGIN IMMEDIATE');
      try{
        for(const [day,values] of rowsByDay)put.run(key,day,at,JSON.stringify([...values.values()].sort((a,b)=>a[0]-b[0])));
        trim.run();
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
    }
    return rowsByDay.size;
  }

  function start({from,to,days,contract,key,scope},today,background){
    const [endDate,endTime]=exchangeInstant(addDays(to,1),0).split('T');
    const end=to===today?'':`${endDate.replaceAll('-','')}-${endTime.slice(0,8)}`;
    const work=(async()=>{
      let result;
      try{result=await request({...contract,end,duration:`${days} D`});}
      catch{result={status:'unavailable'};}
      if(closed)return 'disabled';
      const at=now(),count=result?.bars?.length<=50_000?storeBars(key,from,to,result,at):0;
      const reason=count?null:Object.hasOwn(messages,result?.status)?result.status:'empty';
      if(recent.size>=256)recent.delete(recent.keys().next().value);
      recent.set(scope,{reason,at,retryAt:at+(reason?30_000:to===today?60_000:3_600_000)});
      return reason;
    })().finally(()=>{pending=null;});
    pending={scope,work,background};
    return work;
  }

  function tick(){
    if(!enabled||closed||pending||!readTrades)return;
    const clock=now(),today=marketDay(clock);
    const candidates=['ibkr','workspace'].flatMap(journal=>readTrades(journal))
      .filter(trade=>trade.expiration>=today)
      .sort((a,b)=>a.expiration.localeCompare(b.expiration)||(b.exitAt||b.entryAt).localeCompare(a.exitAt||a.entryAt));
    for(const trade of candidates){
      const window=tradeWindow(trade,today);
      if(!window||window.days>31)continue;
      const last=recent.get(window.scope);
      if(last&&clock<Math.max(last.retryAt,last.at+5*60_000))continue;
      const lastNeeded=window.to<today?Date.parse(exchangeInstant(addDays(window.to,1),0)):
        Math.min(clock-5*60_000,Date.parse(exchangeInstant(window.to,16,20)));
      const records=select.all(window.key,window.from,window.to);
      if(records.some(row=>row.day===window.to&&row.fetched_at>=lastNeeded))continue;
      return start(window,today,true);
    }
  }

  function middleware(req,res,next){
    const url=new URL(req.url,'http://localhost');
    if(url.pathname!=='/api/market/option-history')return next();
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    const send=(code,result)=>{res.statusCode=code;res.end(JSON.stringify(result));};
    if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{message:'Use GET.'});}
    const id=url.searchParams.get('trade'),journal=url.searchParams.get('journal'),frame=url.searchParams.get('interval');
    if(!id||id.length>80||!['workspace','ibkr'].includes(journal)||!Object.hasOwn(frames,frame))return send(400,{message:'Choose a saved trade and chart interval.'});
    const trade=readTrades(journal).find(trade=>trade.id===id);
    if(!trade)return send(404,{message:'This trade is no longer in the journal.'});
    const comparison=frame==='1m'&&url.searchParams.get('compare')==='1'?optionIdentity(trade):null;
    return read(trade,frame).then(result=>send(200,comparison?{...result,comparison}:result),()=>send(503,unavailable('unavailable')));
  }
  const timer=enabled&&background&&readTrades?setInterval(()=>{
    try{tick()?.catch(()=>{});}catch{}
  },30_000):null;
  timer?.unref();
  return {read,middleware,tick,close(){closed=true;clearInterval(timer);}};
}
