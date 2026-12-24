import {exchangeCheck} from '../src/data/provider-access.mjs';
import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {addObservations,maxSeriesBytes,normalizeSeries} from '../src/data/market-internals.mjs';
import {ibkrInternals} from './ibkr-internals.mjs';

export async function readInternals(path,now=Date.now()){
  if(!path)return {status:'unconfigured'};
  try{
    if(!isAbsolute(path))throw Error();
    const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
      const stat=await file.stat();
      if(!stat.isFile()||!stat.size||stat.size>maxSeriesBytes)throw Error();
      const bytes=Buffer.alloc(stat.size+1);
      const {bytesRead}=await file.read(bytes);
      if(bytesRead!==stat.size)throw Error();
      const raw=JSON.parse(bytes.toString('utf8',0,bytesRead));
      if(!Array.isArray(raw)&&bytesRead>8192)throw Error();
      const points=normalizeSeries(raw,now);
      return Array.isArray(raw)?{...points.at(-1),history:points}:points[0];
    }finally{await file.close();}
  }catch{return {status:'unavailable'};}
}

export function createInternalsEndpoint(provider=ibkrInternals(),load=readInternals){
  let history=[];
  const checks={};
  async function handle(req,res,next){
    const url=new URL(req.url,'http://localhost');
    const broker=url.pathname==='/api/market/internals/ibkr';
    if(!broker&&url.pathname!=='/api/market/internals')return next();
    function send(code,value){
      res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(value));
    }
    if(!req.auth?.session)return send(401,{});
    if(broker){
      // Opt in only. The app auth middleware verifies origin and CSRF on POST.
      if(req.method!=='POST')return send(405,{});
      const exchange=url.searchParams.get('exchange');
      if(!['NYSE','NASDAQ'].includes(exchange)||req.headers?.['x-desk-internals']!=='stream')return send(400,{});
      const result=provider.read(exchange);
      checks[exchange]=exchangeCheck(result,checks[exchange],new Date().toISOString());
      return send(200,result);
    }
    if(req.method!=='GET')return send(405,{});
    const result=await load(process.env.OPENING_BELL_INTERNALS_FILE);
    if(!result.observedAt)return send(200,result);
    history=addObservations(history,result.history||[result]);
    if(Date.parse(history.at(-1).observedAt)>Date.parse(result.observedAt))return send(200,{status:'out-of-order'});
    return send(200,{...result,history});
  }
  handle.observedAccess=()=>({...checks});
  handle.close=()=>{history=[];provider.close();};
  return handle;
}
export const marketInternals=createInternalsEndpoint();
