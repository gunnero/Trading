import {optionRisk} from './option-risk.mjs';
import {livePositions} from './live-positions.mjs';
import {positionReview} from './position-review.mjs';
import {chainArchive} from './chain-archive.mjs';
import {decisions} from './decisions.mjs';
import {pinQuotes} from './pin-quotes.mjs';
import {patternHistory} from '../src/data/personal-reminders.mjs';
import {tradeNotes} from './trade-notes.mjs';
import {openLots} from '../src/data/active-trade.mjs';
import {contractPlans} from './contract-plans.mjs';
import {alertSource,contractAlerts} from './contract-alerts.mjs';
import {deskRecord} from './desk-record.mjs';
import {executionReview} from './execution-review.mjs';
import {createOptionFlow} from './option-flow.mjs';
import {parseWatchlist} from '../src/data/market.js';
import {optionListings} from '../src/data/option-listings.mjs';
import {createWallScan} from './option-walls.mjs';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {createChainFeed,parseSelection,fail} from './chain-feed.mjs';
import {createOptionHistory} from './option-history.mjs';
import {marketDay,addDays,validDay} from '../src/data/calendar.mjs';
import {tradingDay} from '../src/data/market-session.mjs';
import {chainClock,fillable} from '../src/data/option-chain.mjs';

const money=value=>Math.round(value*100)/100;
const identity=({key,symbol,listing,right,expiry,strike})=>({key,symbol,...(listing&&{listing}),right,expiry,strike});
const expired=(row,now)=>row.expiry<chainClock(now,row.symbol).first;

export function createOptionPaper(db,feed,now){
  db.exec(`CREATE TABLE IF NOT EXISTS option_paper (
    id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL
  ); INSERT OR IGNORE INTO option_paper VALUES(1,0,'{"picks":[],"positions":[]}')`);
  const get=db.prepare('SELECT revision,data FROM option_paper WHERE id=1');
  const update=db.prepare('UPDATE option_paper SET revision=revision+1,data=? WHERE id=1 AND revision=?');
  function read(){
    const {revision,data}=get.get();
    return {revision,...JSON.parse(data)};
  }
  function change(input){
    const {revision,picks,positions}=read();
    const {action,key,quantity,price,fee}=input;
    const at=now();
    if(input.revision!==revision)throw fail(409,'Paper records changed. Refresh and review again.');
    if(typeof key!=='string'||!key||key.length>100)throw fail(400,'Choose a contract.');
    if(action==='remove'){
      const index=picks.findIndex(row=>row.key===key);
      if(index<0)throw fail(404,'Pick not found.');
      picks.splice(index,1);
    }else if(action==='save'){
      const row=feed.resolve(key);
      if(expired(row,at)||picks.length>=50||picks.some(p=>p.key===key))throw fail(409,'Save up to 50 distinct unexpired contracts.');
      picks.unshift({...identity(row),saved:at});
    }else if(['buy','sell'].includes(action)){
      if(input.confirm!==true||!Number.isInteger(quantity)||quantity<1||quantity>100||
        !Number.isFinite(fee)||fee<0||fee>100||money(fee)!==fee)throw fail(400,'Review the simulation quantity and fee.');
      const row=feed.resolve(key);
      const buy=action==='buy',side=buy?'ask':'bid';
      if(expired(row,at)||!fillable(row,side,quantity,chainClock(at,row.symbol),at)||price!==row[side])throw fail(409,'Quote changed or insufficient fresh size. Review the current quote.');
      const fill={at,price,fee,quantity,bid:row.bid,ask:row.ask,bidAt:row.bidAt,askAt:row.askAt,
        size:row[side+'Size'],sizeAt:row[side+'SizeAt'],model:row.model};
      if(buy){
        if(positions.filter(p=>!p.exit&&!expired(p,at)).length>=50)throw fail(409,'Close an open simulation first.');
        positions.unshift({...identity(row),id:randomUUID(),entry:fill});
      }else{
        const position=positions.find(p=>p.id===input.position&&p.key===key&&!p.exit);
        if(!position||position.entry.quantity!==quantity)throw fail(409,'Review the open paper position.');
        position.exit=fill;
        position.net=money(((price-position.entry.price)*100-fee-position.entry.fee)*quantity);
      }
    }else throw fail(400,'Choose a paper action.');
    if(!update.run(JSON.stringify({picks,positions}),revision).changes)throw fail(409,'Refresh paper records.');
    return read();
  }
  return {read,change};
}

async function body(req){
  if(req.headers['content-type']?.split(';')[0]!=='application/json')throw fail(415,'JSON required.');
  const parts=[];let size=0;
  for await(const part of req){
    size+=part.length;if(size>4096)throw fail(413,'Request too large.');
    parts.push(part);
  }
  try{
    const input=JSON.parse(Buffer.concat(parts).toString('utf8'));
    if(input&&typeof input==='object'&&!Array.isArray(input))return input;
  }catch{}
  throw fail(400,'Invalid options request.');
}

export function createOptionsChain({db,policy,now=Date.now,readTrades=null,readRisk=null,reviewedTrades=()=>[],lastSync=()=>null,watchText=()=>'',
  python=process.env.NODE_ENV==='test'?undefined:process.env.OPENING_BELL_IBKR_MARKET_PYTHON,
  port=process.env.OPENING_BELL_IBKR_MARKET_PORT||'4001',
  clientId=Number(process.env.OPENING_BELL_IBKR_MARKET_CLIENT_ID||71)+4,
  feed=createChainFeed({python,port,clientId,now}),load}){
  // Chain chart browsing must never evict the journal's stored executions or candles.
  const cache=new DatabaseSync(':memory:');
  const archive=chainArchive(db,now,policy);
  const history=createOptionHistory({db:cache,python,port,clientId:clientId+1,now,load,readTrades:()=>[]});
  const walls=createWallScan(feed,now),flow=createOptionFlow({now});
  const listings=()=>optionListings(parseWatchlist(watchText(),{allowEmpty:true}));
  const allowed={resolve(key){
    const row=feed.resolve(key);
    if(row.listing&&listings().get(row.listing)?.symbol!==row.symbol)throw fail(409,'This listing is no longer on your watchlist.');
    return row;
  }};
  const evidence=readTrades&&executionReview(process.env.NODE_ENV==='test'&&process.env.OPENING_BELL_DATA_DIR?
    process.env.OPENING_BELL_DATA_DIR+'/execution-cache':new URL('../.cache/execution-review/',import.meta.url).pathname,now,policy);
  const pins=pinQuotes({store:deskRecord(db,'verified-pins',[]),now,resolve:key=>allowed.resolve(key),
    listed:r=>listings().get(r.listing)?.symbol===r.symbol});
  const monitor=livePositions({python,port,clientId:clientId+3,now,resolve:pins.historyLeg});
  const notes=tradeNotes({store:deskRecord(db,'trade-notes',[]),resolve:key=>pins.historyLeg(key),now});
  const alerts=contractAlerts({pins,findPlan:id=>plans.find(id),store:deskRecord(db,'contract-alerts',{rules:[]}),now,resolve:key=>allowed.resolve(key),
    source:alertSource({python,port,clientId:clientId+2,now})});
  const plans=contractPlans({store:deskRecord(db,'contract-plans',[]),now,
    resolve:(key,discussion)=>(discussion&&pins.historyLeg(key))||allowed.resolve(key)});
  const log=decisions({store:deskRecord(db,'decision-log',[]),now,resolve:key=>allowed.resolve(key)});
  const paper=createOptionPaper(db,allowed,now);
  const links=deskRecord(db,'plan-fill-links',[]);
  const positions=positionReview({store:links,plans,
    readTrades:()=>readTrades?.()||[],resolve:key=>pins.historyLeg(key)});
  async function middleware(req,res,next){
    const {pathname,searchParams:params}=new URL(req.url,'http://localhost');
    if(!['/api/options/observations','/api/options/journal-patterns','/api/options/trade-notes','/api/options/strategy-spreads','/api/desk/decisions','/api/options/pins','/api/options/plan-checks','/api/options/plans','/api/options/alerts','/api/options/execution-review','/api/options/flow','/api/options/walls','/api/options/chain','/api/options/history','/api/options/paper'].includes(pathname))return next();
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json');
    function send(code,data){res.statusCode=code;res.end(JSON.stringify(data));}
    try{
      if(pathname==='/api/options/journal-patterns'){
        if(req.method!=='GET')throw fail(405,'Use GET.');
        const leg=pins.historyLeg(params.get('key'));
        if(!leg)throw fail(409,'Verify this contract again.');
        return send(200,patternHistory(reviewedTrades(),leg,now()));
      }
      if(pathname==='/api/options/trade-notes'){
        if(req.method==='GET')return send(200,{notes:notes.list()});
        if(req.method==='POST')return send(200,notes.change(await body(req)));
        throw fail(405,'Use GET or POST.');
      }
      if(pathname==='/api/desk/decisions'){
        if(req.method==='POST'){
          const input=await body(req);
          if(typeof input?.key!=='string'||input.key.length>128)throw fail(400,'Choose a verified contract.');
          log.record(input.key);
          return send(200,{recorded:true});
        }
        if(req.method!=='GET')throw fail(405,'Use GET or POST.');
        const day=params.get('day');
        if(!validDay(day))throw fail(400,'Choose a session date.');
        const fills=(readTrades?.()||[]).filter(t=>marketDay(t.entryAt)===day||(t.exitAt&&marketDay(t.exitAt)===day));
        return send(200,{day,selections:log.read(day),plans:plans.list().plans.filter(p=>marketDay(p.created)===day),
          alerts:alerts.read().history.filter(a=>marketDay(a.hit.at)===day),
          matched:fills.length<=3000?plans.checks(fills):[]});
      }
      if(pathname==='/api/options/pins'){
        if(req.method==='POST')return send(200,pins.register((await body(req)).key));
        if(req.method==='GET')return send(200,pins.read(params.getAll('key')));
        throw fail(405,'Use GET or POST.');
      }
      if(pathname==='/api/options/plans'){
        if(req.method==='POST'){
          const input=await body(req);
          if(input.action==='positions')return send(200,await monitor.read(input));
          if(input.action==='associate')return send(200,positions.link(input));
          if(input.action==='delete'&&typeof input.id==='string'&&alerts.read().rules.some(r=>r.planId===input.id))
            throw fail(409,'Remove this plan’s alerts before deleting it.');
          return send(200,plans.change(input));
        }
        if(req.method==='GET'&&params.get('risk')==='1'){
          if(!readRisk)throw fail(503,'Journal unavailable.');
          const {trades,coverage,lastSync:at}=readRisk();
          return send(200,{...optionRisk(trades,plans.all(),links.read(),now()),coverage,lastSync:at});
        }
        if(req.method==='GET'&&params.has('monitor')){
          const keys=params.getAll('monitor');
          return send(200,{positions:positions.read(keys),plans:plans.list().plans.filter(p=>keys.includes(p.key)),lastSync:lastSync()});
        }
        if(req.method==='GET'&&params.has('active')){
          const leg=pins.historyLeg(params.get('active'));
          if(!leg)throw fail(409,'Reopen the contract to verify it.');
          return send(200,{plans:plans.list().plans.filter(p=>p.key===leg.key),
            lots:openLots(leg,readTrades?.()||[]),lastSync:lastSync()});
        }
        if(req.method==='GET')return send(200,plans.list());
        throw fail(405,'Use GET or POST.');
      }
      if(pathname==='/api/options/alerts'){
        if(req.method==='POST')return send(200,alerts.change(await body(req)));
        if(req.method==='GET'&&params.has('choices'))return send(200,alerts.choices(feed.currentKeys(),params.getAll('pin')));
        if(req.method==='GET')return send(200,alerts.read());
        throw fail(405,'Use GET or POST.');
      }
      if(pathname==='/api/options/flow'&&req.method==='POST')return send(200,flow.configure(await body(req)));
      if(pathname==='/api/options/paper'&&req.method==='POST')return send(200,paper.change(await body(req)));
      if(req.method!=='GET')throw fail(405,'Use GET.');
      if(pathname==='/api/options/strategy-spreads'){
        const day=params.get('day');
        if(!validDay(day))throw fail(400,'Choose a session date.');
        if(!readTrades)throw fail(503,'Journal unavailable.');
        const trades=readTrades().filter(t=>t.exitAt&&marketDay(t.exitAt)<=day);
        return send(200,{day,...await evidence.entrySpreads(trades)});
      }
      if(pathname==='/api/options/plan-checks'){
        const day=params.get('day');
        if(!validDay(day))throw fail(400,'Choose a session date.');
        if(!readTrades)throw fail(503,'Journal unavailable.');
        const trades=readTrades().filter(t=>marketDay(t.entryAt)===day||(t.exitAt&&marketDay(t.exitAt)===day));
        if(trades.length>3000)throw fail(413,'Too many trades for one scorecard.');
        return send(200,{day,checks:plans.checks(trades)});
      }
      if(pathname==='/api/options/execution-review'){
        const trade=readTrades?.().find(t=>t.id===params.get('trade'));
        if(!trade)throw fail(404,'Journal trade unavailable.');
        let candidates=null;
        try{candidates=plans.candidates(trade);}catch{/* Quote review remains available. */}
        let during=[];
        try{during=notes.list(trade);}catch{/* Keep the execution review available. */}
        return send(200,{...evidence.review(trade),plans:candidates,notes:during});
      }
      if(pathname==='/api/options/flow')return send(200,await flow.read(listings()));
      if(pathname==='/api/options/paper')return send(200,paper.read());
      if(pathname==='/api/options/walls'){
        const selected=params.has('listing')?parseSelection(params,listings()):null;
        return send(200,walls.read(selected));
      }
      if(pathname==='/api/options/observations'){
        const key=params.get('listing'),day=params.get('day');
        if(!listings().has(key)||day&&!validDay(day))throw fail(400,'Choose a current listing and session.');
        return send(200,archive.history(key,day));
      }
      if(pathname==='/api/options/chain'){
        const view=parseSelection(params,params.has('listing')?listings():null);
        if(params.get('aggregate')==='1')view.aggregate=true;
        const data={...feed.read(view,params.get('select')==='1'),clock:chainClock(now(),view.symbol),serverTime:now()};
        try{archive.capture(data);}catch{data.archiveUnavailable=true;}
        try{evidence?.capture(data,key=>feed.resolve(key));}catch{/* Cache failure must never block quotes. */}
        return send(200,data);
      }
      const key=params.get('key'),frame=params.get('frame');
      const row=pins.historyLeg(key)||allowed.resolve(key);
      if(!['1m','2m','5m','15m'].includes(frame))throw fail(400,'Invalid interval.');
      const today=marketDay(now());
      const session=Array.from({length:10},(_,i)=>tradingDay(addDays(today,-i)))
        .find(d=>d.kind==='session'&&now()>=Date.parse(d.open));
      if(!session)throw fail(503,'No verified session is available.');
      const data=await history.read({symbol:row.symbol,conId:row.id,optionType:row.right==='C'?'CALL':'PUT',
        strike:row.strike,multiplier:100,expiration:row.expiry,entryAt:session.open,exitAt:session.close},frame);
      return send(200,{...data,key:row.key,frame,day:session.day});
    }catch(error){send(error.status||500,{message:error.status?error.message:'Options service unavailable.'});}
  }
  return {middleware,flowStatus:flow.status,close(){monitor.close();archive.close();alerts.close();evidence?.close();flow.close();feed.close();history.close();cache.close();}};
}
