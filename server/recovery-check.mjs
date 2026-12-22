import {Worker} from 'node:worker_threads';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// The worker reports only counts, revision and fixed category codes. Keep
// SQLite's synchronous integrity checks off the request/market update loop.
export async function rehearse(filename){
  const staging=await mkdtemp(join(tmpdir(),'desk-check-'));
  try{
    const worker=new Worker(new URL('./recovery-worker.mjs',import.meta.url),{
      workerData:{filename,staging},execArgv:[],env:{}
    });
    return await new Promise(resolve=>{
      let result;
      const timer=setTimeout(()=>{void worker.terminate();},90000);
      worker.once('message',message=>{result=message;});
      worker.once('error',()=>{result=null;});
      worker.once('exit',code=>{
        clearTimeout(timer);
        resolve(code===0&&result?result:{checked:Date.now(),failed:'interrupted'});
      });
    });
  }finally{await rm(staging,{recursive:true,force:true});}
}
