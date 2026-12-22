import {execFile} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fail} from './chain-feed.mjs';

const script=fileURLToPath(new URL('./ibkr-positions.py',import.meta.url));
function snapshot(ids,{python,port,clientId,signal}){
  return new Promise((resolve,reject)=>{
    const child=execFile(python,['-I',script,String(port),String(clientId)],{
      signal,timeout:10000,maxBuffer:128*1024,env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'}
    },(error,stdout)=>{
      if(error)return reject(error);
      try{resolve(JSON.parse(stdout));}catch{reject(Error());}
    });
    child.stdin.on('error',reject);
    child.stdin.end(JSON.stringify(ids));
  });
}

// A dedicated short-lived API client avoids modifying the quote subscriptions.
// No positions, account identifiers or average costs are persisted.
export function livePositions({python,port,clientId,now,resolve,load=snapshot}){
  let active,next=0,closed=false;
  async function read({keys,confirm}){
    if(confirm!==true||!Array.isArray(keys)||!keys.length||keys.length>8||
       keys.some(k=>typeof k!=='string'||!k||k.length>128)||new Set(keys).size!==keys.length)
      throw fail(400,'Confirm a position check for up to eight contracts.');
    if(!python||!isAbsolute(python)||!Number.isInteger(clientId)||clientId<1||!/^\d{1,5}$/.test(port)||+port>65535||!+port)
      throw fail(503,'Read-only TWS access is not configured.');
    if(closed||active||now()<next)throw fail(429,'Position checks are temporarily paused. Retrying on the next refresh.');
    const legs=keys.map(resolve).filter(l=>Number.isSafeInteger(l?.id)&&l.id>0);
    const byId=new Map(legs.map(l=>[l.id,l]));
    if(!legs.length||byId.size!==legs.length)throw fail(409,'Reopen these contracts to verify their identities.');
    const started=now();
    next=started+10000;
    active=new AbortController();
    try{
      const result=await load([...byId.keys()],{python,port,clientId,signal:active.signal});
      const at=now();
      if(closed||at-started>11000||at<started||result?.complete!==true||!Array.isArray(result.rows)||result.rows.length>500)throw Error();
      const matches=new Map();
      for(const row of result.rows){
        const leg=byId.get(row.id);
        if(!leg||row.type!=='OPT'||row.currency!=='USD'||row.symbol!==leg.symbol||row.right!==leg.right||
           row.strike!==leg.strike||row.expiration!==leg.expiry.replaceAll('-','')||row.multiplier!=='100'||
           !Number.isSafeInteger(row.quantity))throw Error();
        if(!matches.has(leg.key))matches.set(leg.key,[]);
        if(row.quantity!==0)matches.get(leg.key).push(row.quantity);
      }
      return {at,rows:legs.filter(l=>resolve(l.key)?.id===l.id).map(({key})=>({key,quantities:matches.get(key)||[]}))};
    }catch{
      throw fail(503,'No complete TWS position snapshot. Check the connection and account permissions.');
    }finally{active=null;}
  }
  return {read,close(){closed=true;active?.abort();}};
}
