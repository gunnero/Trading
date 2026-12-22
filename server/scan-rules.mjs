import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {checkedRules} from '../src/data/scan-rules.mjs';

// Single-owner append-only rule history in the managed private data directory.
// Never backdate a version or rewrite a workspace or broker trade.
export function scanRules(directory){
  const path=join(directory,'scan-rules.json');
  let writing=false;
  async function read(){
    const data=await readFile(path,'utf8').catch(e=>{if(e.code==='ENOENT')return '[]';throw e;});
    const versions=JSON.parse(data);
    if(!Array.isArray(versions)||versions.some((v,i)=>v.id!==i+1||!Number.isFinite(Date.parse(v.at))||
      (i>0&&v.at<=versions[i-1].at)||!checkedRules(v.rules)))throw Error('Rule history unavailable');
    return versions;
  }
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
