import {workerData,parentPort} from 'node:worker_threads';
import {DatabaseSync,backup} from 'node:sqlite';
import {constants} from 'node:fs';
import {open,readFile,writeFile,lstat,readdir,rm,statfs} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {chartImageValid} from './journal-charts.mjs';

const {filename,staging}=workerData;
const root=dirname(filename);
let phase='workspace';
const totals={databases:0,records:0,attachments:0,charts:0};
const ensure=value=>{if(!value)throw Error('Check incomplete');};
const isFile=info=>info.isFile()&&info.nlink===1;
const optional=async path=>lstat(path).catch(error=>{
  if(error.code==='ENOENT')return null;
  throw error;
});
const allValid=(db,sql)=>ensure(!db.prepare(sql).get());
function inspect(db){
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
  ensure(db.prepare('PRAGMA integrity_check(1)').get().integrity_check==='ok');
  allValid(db,'PRAGMA foreign_key_check');
  if(phase==='workspace'){
    const {revision,document}=db.prepare('SELECT revision,document FROM workspace WHERE id=1').get();
    ensure(Number.isSafeInteger(revision)&&revision>=0&&JSON.parse(document)?.preferences);
    totals.revision=revision;
    allValid(db,'SELECT 1 FROM level_versions WHERE NOT json_valid(sheet) LIMIT 1');
  }else if(phase==='account'){
    ensure(db.prepare('SELECT 1 FROM owner WHERE id=1').get());
    ensure(db.prepare('SELECT 1 FROM ibkr_journal WHERE id=1 AND json_valid(result) AND json_valid(fills) AND json_valid(notes)').get());
    allValid(db,'SELECT 1 FROM desk_conversations WHERE NOT json_valid(turns) LIMIT 1');
    allValid(db,'SELECT 1 FROM desk_lessons WHERE NOT json_valid(lesson) LIMIT 1');
  }else if(phase==='portfolio'){
    ensure(db.prepare("SELECT 1 FROM portfolio_document WHERE id=1 AND json_type(document,'$.accounts')='array'").get());
  }else if(phase==='ledger'){
    ensure(db.prepare("SELECT 1 FROM transfers WHERE id=1 AND json_type(document,'$.rows')='array'").get());
  }else if(phase==='journal'){
    allValid(db,'SELECT 1 FROM cfd_records WHERE NOT json_valid(data) LIMIT 1');
  }else if(phase==='observations'){
    allValid(db,'SELECT 1 FROM samples WHERE NOT json_valid(snapshot) LIMIT 1');
    totals.observations=true;
  }
}

async function database(area,file,required=true){
  phase=area;
  const info=await optional(file);
  if(!info&&!required)return;
  ensure(info&&isFile(info)&&info.size>0);
  const path=join(staging,'copy.sqlite');
  const source=new DatabaseSync(file,{readOnly:true});
  try{
    const space=await statfs(staging);
    const bytes=source.prepare('PRAGMA page_count').get().page_count*source.prepare('PRAGMA page_size').get().page_size;
    if(space.bavail*space.bsize<bytes*2+128*1024*1024){phase='space';throw Error();}
    await backup(source,path,{rate:512});
  }finally{source.close();}
  const copy=new DatabaseSync(path,{readOnly:true});
  try{inspect(copy);}finally{copy.close();}
  // Each database is an independent snapshot. Reuse space for the next one.
  for(const suffix of ['','-wal','-shm'])await rm(path+suffix,{force:true});
  totals.databases++;
}

async function readCopy(path,limit){
  const source=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const target=join(staging,'record');
  try{
    const info=await source.stat();
    ensure(isFile(info)&&info.size>0&&info.size<=limit);
    const bytes=await source.readFile();
    ensure(bytes.length===info.size);
    await writeFile(target,bytes,{mode:0o600,flag:'wx'});
    const copy=await readFile(target);
    ensure(copy.equals(bytes));
    return copy;
  }finally{await source.close();await rm(target,{force:true});}
}
async function json(path,limit=16000000){
  const data=JSON.parse((await readCopy(path,limit)).toString('utf8'));
  ensure(data&&typeof data==='object');
  totals.records++;
  return data;
}
const signatures={png:'89504e470d0a1a0a',jpg:'ffd8ff',pdf:'255044462d'};
async function records(){
  phase='records';
  const names=['desk-studies','scan-rules','decision-log','contract-plans','contract-alerts','verified-pins','plan-fill-links','trade-notes',
    'range-alerts','desk-library','ai-budget','chat-flags','sharing-policy','backup-receipts'];
  for(const name of names){
    const path=join(root,name+'.json');
    if(await optional(path))await json(path);
  }
  for(const scope of ['journal','costs','watchlists','practice','goals','news']){
    phase='records';
    const folder=join(root,'records-'+scope),info=await optional(folder);
    if(!info)continue;
    ensure(info.isDirectory());
    const files=await readdir(folder);
    if(!files.length)continue;
    const state=await json(join(folder,'index.json'),5000000);
    ensure(Number.isSafeInteger(state.revision)&&state.revision>=0&&Array.isArray(state.entries)&&Array.isArray(state.files)&&state.files.length<=100);
    ensure(state.entries.every(row=>typeof row?.key==='string'&&row.key.length&&row.value&&typeof row.value==='object'));
    const seen=new Set();
    phase='attachments';
    for(const {id,ext,size} of state.files){
      ensure(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id)&&!seen.has(id)&&Object.hasOwn(signatures,ext));
      seen.add(id);
      const bytes=await readCopy(join(folder,id),3*1024*1024);
      ensure(bytes.length===size&&bytes.toString('hex',0,8).startsWith(signatures[ext]));
      totals.attachments++;
    }
    ensure(files.every(name=>name==='index.json'||seen.has(name)));
  }
  for(const group of ['journal-charts','journal-drafts']){
    phase=group==='journal-charts'?'charts':'drafts';
    const folder=join(root,group),info=await optional(folder);
    if(!info)continue;
    ensure(info.isDirectory());
    for(const name of await readdir(folder)){
      if(phase==='drafts'&&/^[a-zA-Z0-9_-]+\.json$/.test(name))await json(join(folder,name),500000);
      if(phase==='charts'&&name.endsWith('.png')){
        ensure(chartImageValid(await readCopy(join(folder,name),2*1024*1024)));
        totals.charts++;
      }
    }
  }
}

try{
  await database('workspace',filename);
  await database('account',join(root,'auth.sqlite'));
  // Check the presence of the separate key without reading its contents.
  const key=await lstat(join(root,'auth.key'));
  ensure(isFile(key)&&key.size===32);
  await database('portfolio',join(root,'portfolio.sqlite'));
  await database('ledger',join(root,'transfers.sqlite'));
  await database('journal',join(root,'trading212-cfd.sqlite'));
  await database('observations',join(root,'chain-observations.sqlite'),false);
  await records();
  parentPort.postMessage({...totals,checked:Date.now()});
}catch{
  parentPort.postMessage({checked:Date.now(),failed:phase});
}
