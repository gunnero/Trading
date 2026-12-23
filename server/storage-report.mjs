import {lstat,readdir,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const cachePath=fileURLToPath(new URL('../.cache/',import.meta.url));
const recordFolders=new Set(['records-journal','records-practice','records-watchlists','records-goals','records-news','records-costs']);
const dbName=/^(auth|workspace|portfolio|transfers|trading212-cfd|chain-observations)\.sqlite(?:-wal|-shm|-journal)?$/;
const feedCache=/^(?:briefing-feeds|company-data|market-data|earnings|earnings-revenue)\.json$/;
const fxCache=/^nbrm-(?:rates-cache|history-\d{4}-\d{2})\.json$/;
const dayOptions={
  days:[null,0,1,7,30],
  archiveDays:[0,30,90,180],
  reviewDays:[0,7,30,90,180,365],
  quoteDays:[0,1,3,7],
  deleteArchivedDays:[0,30,90,180,365],
  limitPreviousQuotes:[true,false]
};

// Each selector changes only its own setting. Accept the original two-field
// payload from tabs opened before this release, and preserve other preferences.
export function retentionUpdate(previous,action){
  if(action?.type!=='retention')return null;
  const keys=Object.keys(action).filter(key=>key!=='type');
  if((action.deleteArchivedDays||action.limitPreviousQuotes)&&action.confirmExpiry!==true)return null;
  if(action.confirmExpiry===true)keys.splice(keys.indexOf('confirmExpiry'),1);
  if(!keys.length||!keys.every(key=>Object.hasOwn(dayOptions,key)&&dayOptions[key].includes(action[key])))return null;
  const next={...previous};
  for(const key of keys)next[key]=action[key];
  return next;
}

// Report logical file sizes. A chain database is history only, so its bytes
// do not also appear in the other databases. Never expose filenames, trade
// records, chat text, credentials or any data from managed backup directories.
export async function storageReport({directory,db},{cache=cachePath,execution=process.env.NODE_ENV==='test'?
  join(directory,'execution-cache'):join(cache,'execution-review')}={}){
  const report={databases:0,chain:0,recordFiles:0,documents:0,charts:0,quotes:0,feeds:0,
    attachmentCount:0,chartCount:0,historyBytes:null,chats:null,chatBytes:null,incomplete:false};
  async function measure(folder,category,required=false){
    try{
      const info=await lstat(folder);
      if(!info.isDirectory()){report.incomplete=true;return;}
      const entries=await readdir(folder,{withFileTypes:true});
      const files=entries.filter(entry=>entry.isFile()&&category(entry.name));
      // Execution recordings have up to seven days of five-minute buckets.
      // Keep the filesystem queue bounded even during a full trading week.
      for(let start=0;start<files.length;start+=12){
        await Promise.all(files.slice(start,start+12).map(async entry=>{
          const kind=category(entry.name);
          try{
            const file=await lstat(join(folder,entry.name));
            if(!file.isFile()){report.incomplete=true;return;}
            report[kind]+=file.size;
            if(kind==='documents')report.attachmentCount++;
            if(kind==='charts')report.chartCount++;
          }catch{report.incomplete=true;}
        }));
      }
      return entries;
    }catch(error){if(required||error.code!=='ENOENT')report.incomplete=true;}
    return [];
  }
  const root=await measure(directory,name=>{
    if(dbName.test(name))return name.startsWith('chain-')?'chain':'databases';
    if(fxCache.test(name))return 'feeds';
    if(/^[a-z0-9-]+\.json$/.test(name)&&!/(?:backup|owner-setup)/.test(name))return 'recordFiles';
  },true);
  for(const entry of root||[]){
    if(!entry.isDirectory())continue;
    if(recordFolders.has(entry.name)){
      await measure(join(directory,entry.name),name=>name==='index.json'?'recordFiles':/^[a-f0-9-]{36}$/.test(name)?'documents':null);
    }
    if(entry.name==='journal-charts')await measure(join(directory,entry.name),name=>name.endsWith('.png')?'charts':null);
  }
  // The installed application has a trusted cache mount at the configured
  // root. Do not follow symlinks inside it, the workspace or attachment sets.
  try{
    const mounted=cache===cachePath?await realpath(cache):cache;
    await measure(mounted,name=>feedCache.test(name)?'feeds':null);
  }catch(error){if(error.code!=='ENOENT')report.incomplete=true;}
  await measure(execution,name=>/^\d+(?:-(?:1|3)d)?\.jsonl$/.test(name)?'quotes':null);
  // Logical payloads are already included in database file sizes. No text or
  // record IDs leave SQLite. Older or unavailable tables stay unknown.
  try{
    const chats=db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(octet_length(turns)),0) AS bytes FROM desk_conversations').get();
    report.chats=chats.count;
    report.chatBytes=chats.bytes;
  }catch{report.incomplete=true;}
  try{
    report.historyBytes=db.prepare('SELECT COALESCE(SUM(octet_length(bars)),0) AS bytes FROM option_chart_history').get().bytes;
  }catch{report.incomplete=true;}
  return report;
}
