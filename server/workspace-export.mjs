import {constants} from 'node:fs';
import {lstat,open,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {DatabaseSync} from 'node:sqlite';
import {tarJSON,tarFile} from '../src/data/desk-archive.mjs';

// Explicit projections exclude auth, connection settings, API credentials,
// order tokens and the separately unlocked transfers ledger.
const tables={
  desk_conversations:'id,title,updated_at,turns',
  desk_lessons:'id,updated_at,lesson',
  desk_model_usage:'month,amount',
  desk_setup_alerts:'id,detail',
  desk_alert_settings:'armed,observed',
  desk_replay_checkpoints:'id,listing,updated,detail',
  strategy_observations:'id,day,details,outcome,decision,comment,decided,sim',
  strategy_settings:'settings',strategy_coverage:'day,detail',
  entry_evidence:'identity,data',
  option_paper:'revision,data',
  ibkr_journal:'fills,notes,revision'
};
const records=['desk-studies','scan-rules','contract-plans','contract-alerts','trade-notes','desk-library','chat-flags',
  'decision-log','plan-fill-links','range-alerts','verified-pins','sharing-policy','ai-budget'];
const optional=async file=>{
  try{return await lstat(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
};
async function read(file,max=16*1024*1024){
  const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const st=await fd.stat();
    if(!st.isFile()||st.size>max||st.nlink!==1)throw Error('Invalid export source');
    const bytes=await fd.readFile();
    if(bytes.length!==st.size)throw Error('Source changed while exporting');
    return bytes;
  }finally{await fd.close();}
}
async function* exportTables(db,sources,counts){
  for(const [name,columns] of Object.entries(sources)){
    if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name))continue;
    const limit=db.prepare('SELECT max(rowid) AS id FROM '+name).get().id;
    const select=db.prepare('SELECT rowid AS __id,'+columns+' FROM '+name+' WHERE rowid>? AND rowid<=? ORDER BY rowid LIMIT 20');
    let cursor=0,part=0;
    counts[name]=0;
    while(cursor<limit){
      const rows=select.all(cursor,limit);
      if(!rows.length)break;
      cursor=rows.at(-1).__id;
      counts[name]+=rows.length;
      yield* tarJSON(name+'-'+String(++part).padStart(5,'0'),rows.map(({__id,...row})=>row));
      await new Promise(resolve=>setImmediate(resolve));
    }
  }
}
const portfolioTables={
  portfolio_valuations:'account_id,at,currency,value',
  portfolio_cashflows:'account_id,reference,at,currency,amount,type',
  portfolio_samples:'account_id,at,currency,pnl',
  portfolio_fills:'account_id,fill_id,at,currency,pnl,ticker',
  portfolio_execution_notes:'account_id,execution_id,reason,notes,updated_at'
};
export async function* workspaceArchive({db,directory},workspace,portfolio=false){
  const counts={},saved=workspace.read();
  const manifest={format:1,startedAt:new Date().toISOString(),revision:saved.revision,counts,
    exclusions:['credentials and sessions','raw broker reports','market data caches'],
    optionalRecords:'Browser preferences and any selected account snapshots or unlocked ledger files are assembled on the requesting device.',
    formatNote:'Numbered files are batches of saved rows. Encoded JSON fields retain their original text. Records are read in sequence.'};
  yield* tarJSON('workspace',saved);
  yield* exportTables(db,tables,counts);
  for(const [name,sources] of [
    ...(portfolio?[['portfolio',portfolioTables]]:[]),
    ['workspace',{level_versions:'id,day,saved,sheet'}],
    ['trading212-cfd',{cfd_records:'id,type,at,currency,result,amount,data'}],
    ['chain-observations',{samples:'id,listing,day,expiry,stamp,snapshot'}]
  ]){
    const path=join(directory,name+'.sqlite'),stat=await optional(path);
    if(!stat)continue;
    if(!stat.isFile())throw Error('Invalid database');
    const source=new DatabaseSync(path,{readOnly:true});
    try{yield* exportTables(source,sources,counts);}finally{source.close();}
  }
  for(const name of records){
    const file=join(directory,name+'.json');
    if(await optional(file))yield* tarJSON(name,JSON.parse(await read(file)));
  }
  for(const scope of ['journal','practice','watchlists','goals','news']){
    const folder=join(directory,'records-'+scope),stat=await optional(folder);
    if(!stat)continue;
    if(!stat.isDirectory())throw Error('Invalid record folder');
    const file=join(folder,'index.json');
    if(!(await optional(file)))continue;
    const index=JSON.parse(await read(file));
    yield* tarJSON('records-'+scope,index);
    if(scope==='journal')for(const attachment of index.files||[]){
      const {id,ext,size}=attachment;
      if(!/^[a-f0-9-]{36}$/.test(id)||!['jpg','png','pdf'].includes(ext))throw Error('Invalid attachment');
      const bytes=await read(join(folder,id),3*1024*1024);
      if(bytes.length!==size)throw Error('Incomplete attachment');
      yield* tarFile(id+'.'+ext,bytes);
    }
  }
  const charts=join(directory,'journal-charts'),stat=await optional(charts);
  if(stat){
    if(!stat.isDirectory())throw Error('Invalid chart folder');
    const index=[];
    for(const name of await readdir(charts)){
      const match=/^(\d{13})_([a-f0-9-]{36})_([A-Z0-9:.!]+)_([0-9mhdDWM]+)\.png$/.exec(name);
      if(!match)continue;
      const [,stamp,id,listing,interval]=match;
      index.push({stamp,id,listing,interval});
      yield* tarFile('chart-'+id+'.png',await read(join(charts,name),2*1024*1024));
    }
    yield* tarJSON('journal-charts',index);
  }
  if(workspace.read().revision!==saved.revision)throw Error('Workspace changed during download');
  yield* tarJSON('manifest',{...manifest,completedAt:new Date().toISOString()});
  yield new Uint8Array(1024);
}
const exporting=new WeakSet();
export async function streamExport(account,workspace,res,portfolio=false){
  if(exporting.has(account)){res.writeHead(409,{'Cache-Control':'no-store'});return res.end();}
  exporting.add(account);
  try{
    account.event('workspace_archive_requested');
    res.writeHead(200,{'Content-Type':'application/x-tar','Content-Disposition':'attachment; filename="workspace.tar"',
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    await pipeline(workspaceArchive(account,workspace,portfolio),res);
  }catch{res.destroy();}finally{exporting.delete(account);}
}
