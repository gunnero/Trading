import {dirname,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {activeContracts} from '../src/data/option-flow.mjs';
import {quoteState,chainClock,positive} from '../src/data/option-chain.mjs';

// Separate bounded observations. Capture only a verified, live window already
// requested by the owner. No extra market subscriptions or broker requests.
export function chainArchive(owner,now,policy){
  let db;
  const last=new Map();
  function store(){
    if(db)return db;
    const file=owner.location?.();
    const connection=new DatabaseSync(file?join(dirname(file),'chain-observations.sqlite'):':memory:');
    connection.exec('CREATE TABLE IF NOT EXISTS samples (id INTEGER PRIMARY KEY, listing TEXT, day TEXT, expiry TEXT, stamp INTEGER, snapshot TEXT)');
    db=connection;
    return db;
  }
  function capture(data){
    const time=now(),clock=chainClock(time,data.symbol),listing=data.listing||data.symbol;
    if(data.status!=='ready'||data.cached||!clock.open||!data.dates?.includes(data.expiry)||data.expiry<clock.first||
      !Number.isFinite(data.at)||data.at>time+1000||data.at<time-15000||!listing||!Array.isArray(data.contracts)||!data.contracts.length)return;
    const days=policy?.read().days;
    if(days===0)return;
    const slot=[listing,data.expiry].join('/');
    if(data.at-last.get(slot)<60000)return;
    const fresh=t=>Number.isFinite(t)&&t>=time-15000&&t<=time+1000;
    const spot=data.stock?.mode===1&&!data.stock.issue&&positive(data.stock.last)&&fresh(data.stock.tradeTime)?data.stock.last:null;
    const qualifying=new Set(activeContracts(data,time).map(c=>c.key));
    const rows=data.contracts.filter(c=>c.symbol===data.symbol&&c.listing===data.listing&&c.expiry===data.expiry&&
      data.window?.includes(c.strike)&&['C','P'].includes(c.right)&&c.key&&(quoteState(c,clock,time)==='Live'||qualifying.has(c.key)))
      .map(c=>({key:c.key,strike:c.strike,right:c.right,qualified:qualifying.has(c.key),
        ...(quoteState(c,clock,time)==='Live'&&{bid:c.bid,ask:c.ask}),
        ...(fresh(c.model?.at)&&{iv:c.model.iv}),
        ...(['volume','oi'].reduce((out,field)=>{
          const at=c[field+'At'];
          if(Number.isSafeInteger(c[field])&&c[field]>=0&&at>=time-300000&&at<=time+1000)out[field]=c[field];
          return out;
        },{}))
      }));
    if(!rows.length)return;
    store().prepare('INSERT INTO samples(listing,day,expiry,stamp,snapshot) VALUES(?,?,?,?,?)')
      .run(listing,clock.today,data.expiry,data.at,JSON.stringify({spot,rows}));
    store().prepare('DELETE FROM samples WHERE id <= (SELECT MAX(id) FROM samples)-2500').run();
    if([1,7,30].includes(days))store().prepare('DELETE FROM samples WHERE stamp < ?').run(time-days*86400000);
    last.set(slot,data.at);
    if(last.size>300)last.delete(last.keys().next().value);
  }
  function history(listing,day){
    const dates=store().prepare('SELECT DISTINCT day FROM samples WHERE listing=? ORDER BY day DESC').all(listing).map(r=>r.day);
    const selected=day||dates[0]||'';
    const records=store().prepare('SELECT stamp,expiry,snapshot FROM samples WHERE listing=? AND day=? ORDER BY stamp').all(listing,selected)
      .map(({stamp,expiry,snapshot})=>({at:stamp,expiry,...JSON.parse(snapshot)}));
    return {listing,dates,selected,records};
  }
  return {capture,history,close(){db?.close();}};
}
