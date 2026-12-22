import {statfs} from 'node:fs/promises';

// Keep counts and a bounded latency window only. Never record request paths,
// headers, parameters, response bodies or account details.
export function serviceHealth(directory){
  const times=[];
  let completed=0,failed=0,interrupted=0,active=0;
  function observe(req,res){
    if(!req.url?.startsWith('/api/'))return;
    const start=performance.now();
    active++;
    res.once('close',()=>{
      active--;
      if(!res.writableFinished){interrupted++;return;}
      if(res.statusCode>=500)failed++;
      times[completed++%512]=Math.round(performance.now()-start);
    });
  }
  async function snapshot(){
    const sorted=times.slice().sort((a,b)=>a-b);
    let disk=null;
    try{
      const {blocks,bavail,bsize}=await statfs(directory);
      if(blocks>0)disk={freeMiB:Math.floor(bavail*bsize/1048576),freePercent:Math.floor(100*bavail/blocks)};
    }catch{/* Leave disk status explicitly unknown. */}
    return {uptimeSeconds:Math.floor(process.uptime()),disk,completed,failed,interrupted,active,
      samples:sorted.length,p95Ms:sorted[Math.ceil(sorted.length*.95)-1]??null};
  }
  async function middleware(req,res,next){
    if(req.url!=='/api/service/health')return next();
    if(req.method!=='GET'){res.writeHead(405,{Allow:'GET'});res.end();return;}
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify(await snapshot()));
  }
  return {observe,snapshot,middleware};
}
