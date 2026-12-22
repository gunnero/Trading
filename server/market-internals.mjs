import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {normalizeInternals} from '../src/data/market-internals.mjs';

const maxBytes=8192;
export async function readInternals(path,now=Date.now()){
  if(!path)return {status:'unconfigured'};
  try{
    if(!isAbsolute(path))throw Error();
    const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
      const stat=await file.stat();
      if(!stat.isFile()||!stat.size||stat.size>maxBytes)throw Error();
      const bytes=Buffer.alloc(maxBytes+1);
      const {bytesRead}=await file.read(bytes);
      if(bytesRead!==stat.size)throw Error();
      return normalizeInternals(JSON.parse(bytes.toString('utf8',0,bytesRead)),now);
    }finally{await file.close();}
  }catch{return {status:'unavailable'};}
}
export async function marketInternals(req,res,next){
  if(new URL(req.url,'http://localhost').pathname!=='/api/market/internals')return next();
  function send(code,value){
    res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify(value));
  }
  if(!req.auth?.session)return send(401,{});
  if(req.method!=='GET')return send(405,{});
  return send(200,await readInternals(process.env.OPENING_BELL_INTERNALS_FILE));
}
