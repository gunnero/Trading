import {marketDay} from '../src/data/calendar.mjs';
import {ruleGroups} from '../src/data/day-recap.mjs';
import {FLEX_BASE,FLEX_MAX_BYTES,flexXml,flexError,parseFlexReport,mergeFills,matchFills,correctFlexTimezone} from './ibkr-flex.mjs';
import {validateTrade} from '../src/data/journal.mjs';

const PURPOSE='ibkr-journal-flex',INTERVAL=15*60000,MANUAL_RETRY=60_000;
const fail=(status,message)=>Object.assign(new Error(message),{status});
// Only store known Flex codes and our own text, never the upstream ErrorMessage.
const flexFailures=new Map([
  ['1010','This legacy query is unsupported. Create an Activity Flex Query.'],
  ['1011','The Flex service account is inactive. Check Flex Web Service in Client Portal.'],
  ['1012','The Flex token expired. Enter a new token in Connection settings.'],
  ['1013','The token’s IP restriction blocked the DESK server. Check the permitted IP in Client Portal.'],
  ['1014','The query is invalid. Check the saved Query ID in Client Portal.'],
  ['1015','The Flex token is invalid. Check the current token in Client Portal.'],
  ['1016','IBKR rejected the account. Check the account selected in the Flex query.'],
  ['1017','IBKR rejected the report reference. Request a new report after the retry time.'],
  ['1018','IBKR limited requests for this token. Wait before retrying.'],
  ['1020','IBKR could not validate the request. Check the Flex token and Query ID.'],
  ['1021','IBKR could not retrieve the report. Try again after the retry time.'],
  ['1025','Too many failed attempts. Check the Flex credentials in Client Portal before retrying.'],
]);
const limited=code=>code==='1018'||code==='1025';
function verifyZone(zone){
  try{
    if(typeof zone!=='string'||zone.length>80)throw Error();
    new Intl.DateTimeFormat('en',{timeZone:zone});
  }catch{throw flexError('Choose the timezone used by your IBKR reports.');}
}
function nextRetry(r,result){
  const lastAttempt=Date.parse(result.lastAttempt);
  // Disconnect retains the last automatic attempt. Keep explicit IBKR limits.
  if(!r.credential&&!limited(result.flexCode)&&Number.isFinite(lastAttempt))return Math.min(r.next_at,lastAttempt+MANUAL_RETRY);
  return r.next_at;
}
function mergeLifecycleReview(records){
  const byContract=new Map();
  for(const record of records){
    const previous=byContract.get(record.contractId);
    byContract.set(record.contractId,{...record,symbol:record.symbol||previous?.symbol||'',events:[...new Set([...(previous?.events||[]),...record.events])]});
  }
  if(byContract.size>20000)throw flexError('The option lifecycle review limit was reached. Saved trades are unchanged.');
  return [...byContract.values()];
}
export function createIbkrJournal(account,{fetcher=fetch,now=Date.now,delay=ms=>new Promise(r=>setTimeout(r,ms)),background=false}={}){
  const db=account.db;
  db.exec(`CREATE TABLE IF NOT EXISTS ibkr_journal(id INTEGER PRIMARY KEY CHECK(id=1),credential TEXT,config TEXT,result TEXT NOT NULL,fills TEXT NOT NULL,notes TEXT NOT NULL,revision INTEGER NOT NULL,next_at INTEGER NOT NULL);
    INSERT OR IGNORE INTO ibkr_journal VALUES(1,NULL,NULL,'{}','[]','{}',0,0);`);
  let pending=null,closed=false;
  const row=()=>db.prepare('SELECT * FROM ibkr_journal WHERE id=1').get();
  function status(r=row()){const result=JSON.parse(r.result),retryAt=nextRetry(r,result);return {configured:!!r.credential,config:r.config?JSON.parse(r.config):null,syncing:!!pending,revision:r.revision,nextAt:retryAt?new Date(retryAt).toISOString():null,...result};}
  function read(){const r=row(),state=status(r);return {...state,...matchFills(JSON.parse(r.fills),JSON.parse(r.notes),state.lifecycleReview)};}
  function optionSnapshot(){
    const r=row(),fills=JSON.parse(r.fills);
    const contracts=new Map(fills.map(fill=>[JSON.stringify([fill.account,fill.executionId]),fill.contractId]));
    const {lifecycleReview=[],lastSuccess,state,configured}=status(r);
    const {journal,unmatched}=matchFills(fills,{},lifecycleReview);
    const trades=journal.trades.map(trade=>({
      ...trade,conId:contracts.get(JSON.stringify([trade.account,trade.entryExecutionId])),
    }));
    return {trades,lastSync:lastSuccess,coverage:{unmatched:unmatched.length,withheld:lifecycleReview.length,
      complete:configured&&state==='ok'&&!unmatched.length&&!lifecycleReview.length}};
  }
  const optionTrades=()=>optionSnapshot().trades;
  async function request(action,token,query){
    const url=new URL(action,FLEX_BASE);url.search=new URLSearchParams({t:token,q:query,v:'3'}).toString();
    const chunks=[];let size=0;
    try{
      const response=await fetcher(url.href,{headers:{Accept:'application/xml','User-Agent':'Node/24 TradingDesk/1'},redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error();
      const reader=response.body.getReader();
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>FLEX_MAX_BYTES){
          await reader.cancel().catch(()=>{});
          break;
        }
        chunks.push(value);
      }
    }catch{throw fail(502,'IBKR could not return the report. Try again when the retry time has passed.');}
    if(size>FLEX_MAX_BYTES)throw flexError('The Flex response exceeds 8 MB. Limit the saved query to one account and the execution section, or shorten its period while keeping the matching entries and exits.');
    return Buffer.concat(chunks).toString('utf8');
  }
  function checkResponse(doc){
    const response=doc.FlexStatementResponse;
    if(!response)return;
    if(response.Status==='Success')return;
    const code=response.ErrorCode;
    if(flexFailures.has(code))throw Object.assign(flexError(`IBKR ${code} — ${flexFailures.get(code)}`),{flexCode:code});
    if(code==='1003')throw flexError('IBKR could not find this query/report. Check the Query ID and reporting period.');
    if(['1001','1004','1005','1006','1007','1008','1009','1019'].includes(code))return 'wait';
    throw flexError('IBKR rejected the report request. Check the token, query IDs, account access and any token IP restriction.');
  }
  async function report(token,config,kind){
    const isActivity=kind==='activity',label=isActivity?'Activity Flex Query':'Trade Confirmation Flex Query';
    const query=isActivity?config.activityQueryId:config.confirmationQueryId;
    try{
      const doc=flexXml(await request('SendRequest',token,query));checkResponse(doc);
      const reference=doc.FlexStatementResponse?.ReferenceCode;
      if(!/^\d{1,30}$/.test(reference||''))throw flexError('IBKR could not start report generation. Try again when the retry time has passed.');
      // Never follow the report-supplied URL or redirects with a credential.
      for(let attempt=0;attempt<4;attempt++){
        await delay(attempt?3000:1000);
        if(closed)throw Error('Closed');
        const raw=await request('GetStatement',token,reference),start=raw.trimStart();
        if(/^<\s*(?:!doctype\s+html|html\b)/i.test(start)||!start)throw flexError('IBKR returned an empty response or a web page. Run the saved query in Client Portal and check that it downloads a report.');
        if(start.startsWith('PK\x03\x04'))throw flexError('IBKR returned a ZIP file. Set the saved query to XML and select a single account.');
        if(!start.startsWith('<'))throw flexError('IBKR returned a non-XML report. Edit the saved query, set its Format to XML, and save it.');
        const result=flexXml(raw);
        if(checkResponse(result)==='wait')continue;
        if(result.FlexQueryResponse)return parseFlexReport(raw,config,kind);
        throw flexError('IBKR returned an unexpected XML response. Run the saved query in Client Portal to check the export.');
      }
      throw flexError('IBKR is still preparing the report. Try again when the retry time has passed.');
    }catch(error){
      if(error.status)error.message=`${label} — ${error.message}`;
      throw error;
    }
  }
  function validateConfig(input){
    if(!input||typeof input.token!=='string'||!/^\d{10,128}$/.test(input.token))throw flexError('Enter the full numeric Flex Web Service token.');
    if(!/^\d{1,20}$/.test(input.activityQueryId||'')||input.confirmationQueryId&&!/^\d{1,20}$/.test(input.confirmationQueryId))throw flexError('Enter the Activity Query ID and, optionally, the Trade Confirmation Query ID.');
    if(input.activityQueryId===input.confirmationQueryId)throw flexError('Use different query IDs for Activity and Trade Confirmations.');
    if(!/^[A-Za-z0-9-]{2,32}$/.test(input.accountId||''))throw flexError('Enter the exact IBKR account ID included in the reports.');
    verifyZone(input.timeZone);
    const config={activityQueryId:input.activityQueryId,confirmationQueryId:input.confirmationQueryId||'',accountId:input.accountId,timeZone:input.timeZone};
    const r=row(),previous=r.config&&JSON.parse(r.config),fills=JSON.parse(r.fills);
    if(fills.length&&(fills[0].account!==config.accountId||previous&&previous.timeZone!==config.timeZone))throw flexError('Saved executions belong to this account and report timezone. Reconnecting cannot change their identity.');
    if(JSON.parse(r.result).lifecycleReview?.length&&previous?.accountId!==config.accountId)throw flexError('Saved lifecycle events belong to this IBKR account. Reconnect using the same account ID.');
    return config;
  }
  function start(input){
    if(closed)throw fail(503,'Journal is shutting down.');
    if(pending)throw fail(409,'An IBKR sync is already running.');
    const r=row(),previous=JSON.parse(r.result),startedAt=now();
    if(nextRetry(r,previous)>startedAt)throw fail(429,'Please wait until the next sync time before retrying IBKR.');
    const config=input?validateConfig(input):r.config&&JSON.parse(r.config);
    if(!config||!input&&!r.credential)throw flexError('Connect IBKR first.');
    const token=input?input.token:account.decrypt(r.credential,PURPOSE);
    const retryInterval=r.credential?INTERVAL:MANUAL_RETRY;
    db.prepare('UPDATE ibkr_journal SET result=?,next_at=? WHERE id=1').run(JSON.stringify({...previous,lastAttempt:new Date(startedAt).toISOString()}),startedAt+retryInterval);
    const task=(async()=>{
      try{
        const activity=await report(token,config,'activity');
        const confirmation=config.confirmationQueryId?await report(token,config,'confirmation'):null;
        if(closed)return;
        const latest=row(),old=JSON.parse(latest.fills);
        const fills=mergeFills(old,[...(confirmation?.fills||[]),...activity.fills]);
        const resolvedExpirations=new Set(activity.fills.filter(fill=>fill.event==='expiration').map(fill=>fill.contractId));
        const oldReview=(JSON.parse(latest.result).lifecycleReview||[]).map(record=>resolvedExpirations.has(record.contractId)?{...record,events:record.events.filter(event=>event!=='Expiration')}:record).filter(record=>record.events.length);
        const lifecycleReview=mergeLifecycleReview([...oldReview,...activity.lifecycleReview,...(confirmation?.lifecycleReview||[])]);
        const matched=matchFills(fills,JSON.parse(latest.notes),lifecycleReview);
        const messages=[];
        if(lifecycleReview.length)messages.push('Contracts with option lifecycle events were held for review and are excluded from journal totals. See Lifecycle review in the IBKR journal.');
        if(matched.unmatched.length)messages.push('Some closing quantities lack matching opening fills. Check the unmatched rows and the Activity query period.');
        const expirationCount=fills.filter(fill=>fill.event==='expiration').length;
        const result={lastAttempt:new Date(now()).toISOString(),lastSuccess:new Date(now()).toISOString(),state:messages.length?'attention':'ok',message:messages.join(' ')||null,executionCount:fills.length-expirationCount,expirationCount,tradeCount:matched.journal.trades.length,unmatchedCount:matched.unmatched.length,skipped:activity.skipped+(confirmation?.skipped||0),coverage:activity.coverage,lifecycleReview};
        db.prepare('UPDATE ibkr_journal SET credential=?,config=?,fills=?,result=?,revision=revision+1,next_at=? WHERE id=1').run(account.encrypt(token,PURPOSE),JSON.stringify(config),JSON.stringify(fills),JSON.stringify(result),now()+INTERVAL);
      }catch(error){
        if(closed)return;
        const failedAt=now();
        const retryAfter=limited(error.flexCode)?INTERVAL:retryInterval;
        db.prepare('UPDATE ibkr_journal SET result=?,next_at=? WHERE id=1').run(JSON.stringify({...previous,state:'error',flexCode:error.flexCode,lastAttempt:new Date(failedAt).toISOString(),message:error.status?error.message:'The report could not be safely reconciled. Check the execution fields; saved trades are unchanged.'}),failedAt+retryAfter);
      }
    })();
    pending=task;void task.finally(()=>{if(pending===task)pending=null;});
    return status();
  }
  function disconnect(){
    if(pending)throw fail(409,'Wait for the current sync to finish before disconnecting.');
    // Keep report configuration with the retained executions to protect timezone identity.
    db.prepare('UPDATE ibkr_journal SET credential=NULL WHERE id=1').run();return status();
  }
  function correctTimezone(input){
    const r=row();
    if(pending)throw fail(409,'Wait for the current IBKR sync to finish before correcting the timezone.');
    if(input?.revision!==r.revision)throw fail(409,'IBKR records changed. Reload the connection before correcting the timezone.');
    if(input.confirmed!==true)throw flexError('Confirm the timezone against your IBKR statement.');
    verifyZone(input.timeZone);
    const config=r.config&&JSON.parse(r.config),old=JSON.parse(r.fills);
    if(!config||!old.length)throw flexError('There are no saved IBKR executions to correct.');
    if(config.timeZone===input.timeZone)return status(r);
    const fills=correctFlexTimezone(old,config.timeZone,input.timeZone);
    const lifecycle=JSON.parse(r.result).lifecycleReview;
    const before=matchFills(old,{},lifecycle).journal.trades;
    const after=matchFills(fills,{},lifecycle).journal.trades;
    const expected=new Map(before.map(trade=>[trade.id,trade.quantity]));
    if(expected.size!==after.length||after.some(trade=>expected.get(trade.id)!==trade.quantity)){
      throw flexError('This timezone would change which fills are matched. Saved records are unchanged.');
    }
    db.prepare('UPDATE ibkr_journal SET config=?,fills=?,revision=revision+1 WHERE id=1')
      .run(JSON.stringify({...config,timeZone:input.timeZone}),JSON.stringify(fills));
    return status();
  }
  function saveNote(input){
    const r=row();if(input?.revision!==r.revision)throw fail(409,'IBKR records changed. Copy your unsaved notes, then reload the journal before saving.');
    const notes=JSON.parse(r.notes),journal=matchFills(JSON.parse(r.fills),notes,JSON.parse(r.result).lifecycleReview).journal;
    const trade=journal.trades.find(t=>t.id===input.id);if(!trade)throw fail(404,'This IBKR trade is no longer in the current matching. Reload the journal.');
    let checked;try{checked=validateTrade({...trade,notes:input.notes,tags:input.tags,review:input.review,risk:input.risk});}catch{throw flexError('Check the note, tags, risk and strategy review values.');}
    notes[trade.id]={notes:checked.notes,tags:checked.tags,review:checked.review,risk:checked.risk,quantity:trade.quantity};
    if(JSON.stringify(notes).length>1500000)throw flexError('IBKR note storage limit reached. Export your journal before adding more notes.');
    db.prepare('UPDATE ibkr_journal SET notes=?,revision=revision+1 WHERE id=1').run(JSON.stringify(notes));return read();
  }
  async function middleware(req,res,next){
    const path=new URL(req.url,'http://localhost').pathname;
    if(!['/api/journal/ibkr/day','/api/settings/ibkr-journal','/api/journal/ibkr','/api/journal/ibkr/sync','/api/journal/ibkr/notes'].includes(path))return next();
    res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    try{
      if(path==='/api/journal/ibkr/day'){
        if(req.method!=='GET')throw fail(405,'Method not supported.');
        const day=marketDay(now()),{journal,lastSuccess,state,configured,unmatched,lifecycleReview=[]}=read();
        const groups=ruleGroups(day,[],journal.trades).map(({source,account,firm,stats})=>{
          const {net,gross,closed,exits,entries,streak,lastLossAt}=stats;
          return {source,account,firm,stats:{net,gross,closed,entries,streak,lastLossAt,exits:exits.map(({cumulativeNet})=>({cumulativeNet}))}};
        });
        res.end(JSON.stringify({day,groups,lastSuccess,state,configured,incomplete:!!(unmatched.length||lifecycleReview.length)}));
        return;
      }
      if(req.method==='GET'&&path==='/api/journal/ibkr'){res.end(JSON.stringify(read()));return;}
      if(req.method==='GET'&&path==='/api/settings/ibkr-journal'){res.end(JSON.stringify(status()));return;}
      if(req.method==='DELETE'&&path==='/api/settings/ibkr-journal'){res.end(JSON.stringify(disconnect()));return;}
      const timezoneChange=req.method==='PATCH'&&path==='/api/settings/ibkr-journal';
      if(req.method!=='POST'&&!timezoneChange)throw fail(405,'Method not supported.');
      if(req.headers['content-type']?.split(';')[0]!=='application/json'||req.headers['x-opening-bell-client']!=='web')throw fail(415,'Use a JSON app request.');
      let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>16000)throw fail(413,'Request too large.');chunks.push(chunk);}
      let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw flexError('Invalid request.');}
      let result;
      if(timezoneChange)result=correctTimezone(input);
      else if(path==='/api/settings/ibkr-journal'){result=start(input);res.statusCode=202;}
      else if(path==='/api/journal/ibkr/sync'){result=start();res.statusCode=202;}
      else if(path==='/api/journal/ibkr/notes')result=saveNote(input);
      else throw fail(405,'Method not supported.');
      res.end(JSON.stringify(result));
    }catch(error){res.statusCode=error.status||500;res.end(JSON.stringify({message:error.status?error.message:'The IBKR journal request could not be completed.'}));}
  }
  function tick(){if(!closed&&!pending&&row().credential&&row().next_at<=now())try{start();}catch{}}
  const timer=background?setInterval(tick,30000):null;
  timer?.unref();
  return {status,read,optionTrades,optionSnapshot,start,disconnect,saveNote,middleware,tick,settled:()=>pending,close(){closed=true;clearInterval(timer);}};
}
