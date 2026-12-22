import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {checkedRules} from '../src/data/scan-rules.mjs';

import {readFileSync} from 'node:fs';

function decode(text){
  const versions=JSON.parse(text);
  if(!Array.isArray(versions)||versions.length>5000)throw Error('Rule history unavailable');
  return versions.map((v,i)=>{
    if(v.id!==i+1||!Number.isFinite(Date.parse(v.at))||
       i>0&&Date.parse(v.at)<=Date.parse(versions[i-1].at))throw Error('Rule history unavailable');
    return {id:v.id,at:v.at,rules:checkedRules(v.rules)};
  });
}
function missing(error){
  if(error.code==='ENOENT')return [];
  throw error;
}
export async function readScanRules(directory){
  try{return decode(await readFile(join(directory,'scan-rules.json'),'utf8'));}catch(error){return missing(error);}
}
// Entry capture is synchronous and reads once per group of fills. A save
// atomically replaces this bounded history so capture never sees a partial file.
export function entryRules(directory){
  if(!directory)return [];
  try{return decode(readFileSync(join(directory,'scan-rules.json'),'utf8'));}catch(error){return missing(error);}
}

// Single-owner append-only rule history in the managed private data directory.
export function scanRules(directory){
  const path=join(directory,'scan-rules.json');
  let writing=false;
  const read=()=>readScanRules(directory);
  return async(req,res,next)=>{
    if(new URL(req.url,'http://localhost').pathname!=='/api/scan-rules')return next();
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
    if(!req.auth?.session)return send(401,{});
    const save=req.method==='POST';
    if(!save&&req.method!=='GET')return send(405,{});
    if(save&&writing)return send(409,{});
    if(save)writing=true;
    try{
      if(!save)return send(200,await read());
      if(req.headers['content-type']!=='application/json'||!(Number(req.headers['content-length'])<=2048))return send(400,{});
      let data,rules;
      try{
        let body='';
        for await(const chunk of req){body+=chunk;if(body.length>2048)return send(413,{});}
        data=JSON.parse(body);
        rules=checkedRules(data.rules);
      }catch{return send(400,{});}
      const versions=await read();
      const at=new Date().toISOString();
      if(data.revision!==versions.length||at<=versions.at(-1)?.at)return send(409,{});
      if(versions.length>=5000)return send(507,{});
      versions.push({id:versions.length+1,at,rules});
      await writeFile(path+'.next',JSON.stringify(versions),{mode:0o600});
      await rename(path+'.next',path);
      send(201,versions);
    }catch{send(503,{});}
    finally{if(save)writing=false;}
  };
}
