import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {validDay} from '../src/data/transfers.mjs';
const SOURCE='https://www.nbrm.mk/KLServiceNOV/EN/GetExchangeRate';
const HOUR=3600000;
const day=now=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Skopje',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const validRates=rates=>['USD','EUR'].every(c=>typeof rates?.[c]==='string'&&/^\d+(\.\d{1,8})?$/.test(rates[c])&&Number(rates[c])>0&&Number(rates[c])<10000);

function dailyRates(raw,start,end){
 if(!Array.isArray(raw)||raw.length>2000)throw Error('Invalid rate list');
 const lists={};
 for(const r of raw){
  const date=r?.datum?.slice(0,10),code=r?.oznaka;
  if(!validDay(date)||date<start||date>end||!['USD','EUR'].includes(code))continue;
  const rates=lists[date]??={MKD:'1'};
  const value=Number.isFinite(r.sreden)&&Number.isFinite(r.nomin)&&r.nomin>0?r.sreden/r.nomin:0;
  // Conflicting or repeated quotes cannot establish a daily fixing.
  rates[code]=!Object.hasOwn(rates,code)&&value>0&&value<10000?value.toFixed(8):null;
 }
 return Object.fromEntries(Object.entries(lists).filter(([,rates])=>validRates(rates)));
}

export function normalizeNbrm(raw,today){
 const start=new Date(Date.parse(today)-7*86400000).toISOString().slice(0,10);
 const lists=dailyRates(raw,start,today),date=Object.keys(lists).sort().at(-1);
 if(!date)throw Error('No complete recent rate list');
 return {date,rates:lists[date],sourceUrl:SOURCE};
}

export function createNbrmRates(directory,{fetchImpl=fetch,now=()=>new Date()}={}){
 let cached=null,checked=-Infinity,pending=null,loaded=false;
 const file=join(directory,'nbrm-rates-cache.json');
 function usable(value){
  const today=day(now());
  return value&&validDay(value.date)&&value.date<=today&&Date.parse(today)-Date.parse(value.date)<=7*86400000&&validRates(value.rates);
 }
 async function download(start,end){
  const fmt=date=>date.split('-').reverse().join('.');
  const url=new URL('https://www.nbrm.mk/KLServiceNOV/GetExchangeRate');
  url.search=new URLSearchParams({StartDate:fmt(start),EndDate:fmt(end),format:'json'});
  const response=await fetchImpl(url,{signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!response.ok)throw Error('Rate provider unavailable');
  let size=0;const chunks=[];
  for await(const part of response.body){
   size+=part.length;if(size>500000)throw Error('Rate list too large');
   chunks.push(Buffer.from(part));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 async function save(path,value){
  try{await writeFile(path+'.tmp',JSON.stringify(value),{mode:0o600});await rename(path+'.tmp',path);}catch{/* Memory cache remains usable. */}
 }
 async function read(){
  if(pending)return pending;
  if(Number(now())-checked<HOUR)return usable(cached)?{...cached,cached:true}:{state:'unavailable',sourceUrl:SOURCE};
  pending=(async()=>{
   if(!loaded){loaded=true;try{const saved=JSON.parse(await readFile(file,'utf8'));if(usable(saved))cached=saved;}catch{}}
   checked=Number(now());const end=day(now()),start=new Date(Date.parse(end)-7*86400000).toISOString().slice(0,10);
   try{
    const value=normalizeNbrm(await download(start,end),end);cached={...value,fetchedAt:now().toISOString(),state:'available'};
    await save(file,cached);return {...cached,cached:false};
   }catch{return usable(cached)?{...cached,cached:true,state:'cached'}:{state:'unavailable',sourceUrl:SOURCE};}
  })().finally(()=>{pending=null;});return pending;
 }

 const months=new Map();
 let retryAfter=0;
 async function loadMonth(month,dates,today){
  const start=month+'-01',path=join(directory,'nbrm-history-'+month+'.json');
  if(!months.has(month))months.set(month,{rates:{},checked:-Infinity,loaded:null,pending:null});
  const state=months.get(month);
  state.loaded??=readFile(path,'utf8').then(text=>{
   for(const [date,rates] of Object.entries(JSON.parse(text))){
    if(validDay(date)&&date.startsWith(month+'-')&&date<=today&&validRates(rates))state.rates[date]=rates;
   }
  }).catch(()=>{});
  await state.loaded;
  if(dates.every(date=>state.rates[date]))return;
  if(state.pending)return state.pending;
  if(Number(now())<retryAfter||Number(now())-state.checked<HOUR)return;
  state.pending=(async()=>{
   state.checked=Number(now());
   const monthEnd=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
   const end=monthEnd<today?monthEnd:today;
   try{
    const published=dailyRates(await download(start,end),start,end);
    // Once a date has a complete fixing, retain it across refreshes and restarts.
    for(const [date,rates] of Object.entries(published))state.rates[date]??=rates;
    await save(path,state.rates);
   }catch{retryAfter=Number(now())+HOUR;}
  })().finally(()=>{state.pending=null;});
  return state.pending;
 }
 async function readHistory(dates){
  const today=day(now()),groups=new Map(),result={};
  for(const date of new Set(dates)){
   if(!validDay(date)||date>today)continue;
   const month=date.slice(0,7);
   if(!groups.has(month))groups.set(month,[]);
   groups.get(month).push(date);
  }
  for(const [month,needed] of groups){
   await loadMonth(month,needed,today);
   for(const date of needed){
    const rates=months.get(month).rates[date];
    if(rates)result[date]=rates;
   }
  }
  return result;
 }
 return {read,readHistory};
}
