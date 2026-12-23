import {createHash} from 'node:crypto';
import {chmodSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {addDays} from '../src/data/calendar.mjs';
import {journalPeriodRange,localToInstant} from '../src/data/journal.mjs';
import {tradeUsesExtendedHours} from '../src/data/journal-chart.mjs';
import {cfdReplayTrade} from '../src/data/trading212-cfd.mjs';

export const CFD_TYPES=['Closed position','Order','Transaction','Overnight interest','Interest on cash'];
export const CFD_IMPORT_BYTES=8*1024*1024;
const DATE='Date (UTC)', CURRENCY='Account currency', RESULT='Total result (account currency)', AMOUNT='Amount (account currency)';
const required=['Record Type',DATE,CURRENCY,'Symbol','Position ID','Order ID','Transaction ID',RESULT,AMOUNT];
const currency=/^[A-Z]{3}$/;
const hash=text=>createHash('sha256').update(text).digest('hex');

function* csvRows(text){
  const field=/(?:"((?:[^"]|"")*)"|([^,"\r\n]*))(?:(,)|\r\n|\r|\n|$)/y;
  let row=[],offset=text.startsWith('\uFEFF')?1:0;
  while(offset<text.length){
    field.lastIndex=offset;
    const match=field.exec(text);
    if(!match||field.lastIndex===offset)throw Error('Invalid CSV quoting or separator.');
    offset=field.lastIndex;
    row.push(match[1]===undefined?match[2]:match[1].replaceAll('""','"'));
    if(!match[3]){yield row;row=[];}
  }
  if(row.length)yield [...row,''];
}

function timestamp(raw){
  const date=raw?.replace(' ','T').replace(/(?:\+00:00|Z)$/,'Z');
  const value=Date.parse(date);
  if(!/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(date)||!Number.isFinite(value)||
    new Date(value).toISOString().slice(0,19)!==date.slice(0,19))throw Error('Invalid UTC timestamp.');
  return value;
}

function minorUnits(raw){
  if(!/^-?\d{1,10}(?:\.\d{1,2})?$/.test(raw))throw Error('Invalid account-currency amount.');
  return Math.round(Number(raw)*100);
}

function parseReport(text){
  const rows=csvRows(text),columns=rows.next().value;
  if(!columns||columns.length>80||new Set(columns).size!==columns.length||
    columns.some(column=>!column||column.length>120)||required.some(key=>!columns.includes(key))){
    throw Error('Expected a Trading 212 CFD history CSV with the original column headers.');
  }
  const records=[];
  for(const fields of rows){
    if(fields.length===1&&!fields[0])continue;
    try{
      if(fields.length!==columns.length||fields.some(value=>value.length>2000))throw Error('Invalid column count or field length.');
      // Empty fields and column order can differ between versions of the report.
      const data=Object.fromEntries(columns.map((key,index)=>[key,fields[index]]).filter(([,value])=>value!=='').sort(([a],[b])=>a<b?-1:a>b?1:0));
      const type=data['Record Type'],at=timestamp(data[DATE]),accountCurrency=data[CURRENCY];
      if(!CFD_TYPES.includes(type)||!currency.test(accountCurrency))throw Error('Invalid record type or account currency.');
      const closed=type==='Closed position';
      if(closed&&(timestamp(data['Date opened (UTC)'])>at||timestamp(data['Date closed (UTC)'])!==at||!data['Position ID']||!data.Symbol)){
        throw Error('Invalid closed position dates or identifiers.');
      }
      const externalId=closed||type==='Order'?data['Order ID']:type==='Interest on cash'?data['Cash interest ID']:type==='Transaction'?data['Transaction ID']:null;
      if((closed||type==='Order')&&!externalId)throw Error('Missing order identifier.');
      const encoded=JSON.stringify(data);
      records.push({key:JSON.stringify([type,externalId||hash(encoded)]),at,type,accountCurrency,encoded,
        result:closed?minorUnits(data[RESULT]):null,amount:data[AMOUNT]===undefined?null:minorUnits(data[AMOUNT])});
    }catch(error){throw Error(`Data record ${records.length+1}: ${error.message}`);}
  }
  if(!records.length)throw Error('This CSV does not contain any CFD records.');
  return records;
}

export function openTrading212Cfd(directory,{stockHistory}={}){
  const filename=join(directory,'trading212-cfd.sqlite');
  const db=new DatabaseSync(filename);
  chmodSync(filename,0o600);
  db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS cfd_records (
      id INTEGER PRIMARY KEY, record_key TEXT UNIQUE NOT NULL, type TEXT NOT NULL,
      at INTEGER NOT NULL, currency TEXT NOT NULL, result INTEGER, amount INTEGER, data TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cfd_records_by_type ON cfd_records(type,at DESC,id DESC);
  `);
  const existing=db.prepare('SELECT data FROM cfd_records WHERE record_key=?');
  const insert=db.prepare('INSERT INTO cfd_records(record_key,type,at,currency,result,amount,data) VALUES(?,?,?,?,?,?,?)');
  const summary=db.prepare('SELECT type,currency,COUNT(*) AS records,MIN(at) AS first,MAX(at) AS last,SUM(result) AS result,SUM(amount) AS amount FROM cfd_records GROUP BY type,currency');
  const closes=db.prepare(`SELECT at,result,currency,record_key,json_extract(data,'$."Order ID"') AS orderId,json_extract(data,'$."Account ID"') AS account,json_extract(data,'$.Symbol') AS symbol,
    json_extract(data,'$."Date opened (UTC)"') AS opened
    FROM cfd_records WHERE type='Closed position' ORDER BY at,id`);
  const symbols=db.prepare(`SELECT DISTINCT json_extract(data,'$.Symbol') AS symbol FROM cfd_records
    WHERE json_type(data,'$.Symbol')='text' ORDER BY symbol`);
  const closedRecord=db.prepare("SELECT data FROM cfd_records WHERE id=? AND type='Closed position'");

  function importReports(reports){
    if(!Array.isArray(reports)||!reports.length||reports.some(report=>typeof report!=='string')||
      reports.reduce((bytes,report)=>bytes+Buffer.byteLength(report),0)>CFD_IMPORT_BYTES)throw Error('Provide CFD CSV reports totaling up to 8 MB.');
    let added=0,duplicates=0,repeatedFiles=0;
    const seen=new Set();
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const report of reports){
        const digest=hash(report);
        if(seen.has(digest)){repeatedFiles++;continue;}
        seen.add(digest);
        for(const row of parseReport(report)){
          const saved=existing.get(row.key);
          if(saved){
            if(row.encoded!==saved.data)throw Error(`A ${row.type.toLowerCase()} has conflicting values under the same broker ID. Import left unchanged.`);
            duplicates++;
          }else{
            insert.run(row.key,row.type,row.at,row.accountCurrency,row.result,row.amount,row.encoded);
            added++;
          }
        }
      }
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return {added,duplicates,repeatedFiles,summary:summary.all()};
  }

  function read(params){
    const view=params.get('view');
    if(view==='performance'){
      return {summary:summary.all(),symbols:symbols.all().map(row=>row.symbol),
        closes:closes.all().map(({record_key,account,orderId,...row})=>({...row,opened:timestamp(row.opened),
          ...(params.get('journal')==='1'&&{reference:hash(record_key),orderId,
            account:typeof account==='string'&&account.length<=80?account.trim():''})}))};
    }
    if(view!==null)return null;
    const type=params.get('type')??CFD_TYPES[0],query=params.get('query')?.trim().toLowerCase()||'';
    const symbol=params.get('symbol')||'',unit=params.get('currency')||'';
    const from=params.get('from')||'',to=params.get('to')||'';
    const offset=Number(params.get('offset')??0),limit=25;
    if(!CFD_TYPES.includes(type)||!Number.isInteger(offset)||offset<0||offset>1_000_000||query.length>80||
      symbol.length>80||unit&&!currency.test(unit))return null;
    let rangeStart=null,rangeEnd=null;
    if(from||to){
      if(!journalPeriodRange('custom',null,{from,to}))return null;
      try{
        rangeStart=Date.parse(localToInstant(from+'T00:00:00'));
        rangeEnd=Date.parse(localToInstant(addDays(to,1)+'T00:00:00'));
      }catch{return null;}
    }
    const filter=`type=? AND (?='' OR json_extract(data,'$.Symbol')=?) AND (?='' OR currency=?)
      AND (? IS NULL OR (at>=? AND at<?)) AND (?='' OR instr(lower(json_extract(data,'$.Symbol')),?)>0
      OR instr(lower(json_extract(data,'$.Instrument')),?)>0 OR instr(lower(json_extract(data,'$."Order ID"')),?)>0
      OR instr(lower(json_extract(data,'$."Position ID"')),?)>0 OR instr(lower(json_extract(data,'$."Transaction type"')),?)>0
      OR instr(lower(json_extract(data,'$.Status')),?)>0)`;
    const args=[type,symbol,symbol,unit,unit,rangeStart,rangeStart,rangeEnd,query,query,query,query,query,query,query];
    const count=db.prepare(`SELECT COUNT(*) AS total FROM cfd_records WHERE ${filter}`).get(...args).total;
    const rows=db.prepare(`SELECT id,at,data FROM cfd_records WHERE ${filter} ORDER BY at DESC,id DESC LIMIT ? OFFSET ?`).all(...args,limit,offset);
    return {summary:summary.all(),total:count,limit,items:rows.map(row=>({id:row.id,at:row.at,fields:JSON.parse(row.data)}))};
  }

  async function middleware(req,res,next){
    const url=new URL(req.url,'http://localhost');
    if(url.pathname!=='/api/journal/trading212-cfd')return next();
    res.setHeader('Content-Type','application/json; charset=utf-8');
    if(req.method!=='GET'){res.setHeader('Allow','GET');res.statusCode=405;res.end(JSON.stringify({message:'Method not allowed.'}));return;}
    if(url.searchParams.get('view')==='replay'){
      const record=url.searchParams.get('record');
      const row=/^[1-9]\d{0,14}$/.test(record)?closedRecord.get(Number(record)):null;
      if(!row){res.statusCode=404;res.end(JSON.stringify({message:'Closed CFD position unavailable.'}));return;}
      const trade=cfdReplayTrade(JSON.parse(row.data));
      const history=trade&&stockHistory?
        await stockHistory({...trade,extended:tradeUsesExtendedHours(trade)}):
        {status:'unavailable',message:'Stock candles are unavailable for this CFD position.'};
      res.end(JSON.stringify(history));
      return;
    }
    const data=read(url.searchParams);
    if(!data)res.statusCode=400;
    res.end(JSON.stringify(data||{message:'Invalid CFD journal filter.'}));
  }
  return {importReports,read,middleware,close:()=>db.close()};
}
