import {reviewFiles} from './review-files.mjs';
import {randomUUID} from 'node:crypto';
import {mkdir,readdir,readFile,unlink,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {validateDrawings} from '../src/data/drawings.mjs';

const root='/api/journal/charts',limit=2*1024*1024;
const png=Buffer.from('89504e470d0a1a0a','hex');
export function chartImageValid(bytes){
  return bytes.length>=45&&bytes.length<=limit&&bytes.subarray(0,8).equals(png)&&
    bytes.readUInt32BE(8)===13&&bytes.toString('latin1',12,16)==='IHDR'&&
    [16,20].every(i=>bytes.readUInt32BE(i)>0&&bytes.readUInt32BE(i)<=4096)&&
    bytes.toString('hex',bytes.length-12)==='0000000049454e44ae426082';
}
export function journalCharts(directory){
  const records=reviewFiles(directory);
  const folder=join(directory,'journal-charts');
  let busy=false;
  async function list(){
    const files=await readdir(folder,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
    return files.flatMap(file=>{
      const match=file.isFile()&&/^(\d{13})_([a-f0-9-]{36})_([A-Z0-9:.!]+)_([0-9mhdDWM]+)\.png$/.exec(file.name);
      if(!match)return [];
      const [,at,id,symbol,frame]=match;
      return [{id,savedAt:Number(at),symbol,frame,name:file.name}];
    }).sort((a,b)=>b.savedAt-a.savedAt);
  }
  return async(req,res,next)=>{
    const {pathname,searchParams}=new URL(req.url,'http://localhost');
    if(pathname!==root)return records(req,res,next);
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    if(!req.auth?.session)return send(401,{});
    const write=req.method!=='GET';
    if(write&&busy)return send(409,{message:'Another capture is being saved. Try again.'});
    if(write)busy=true;
    try{
      const files=await list(),id=searchParams.get('id');
      if(req.method==='GET'&&id===null)return send(200,files.map(({name,...meta})=>meta));
      if(req.method==='POST'){
        const scope=searchParams.get('scope');
        try{validateDrawings({[scope]:[]});}catch{return send(400,{});}
        if(files.length>=100)return send(409,{message:'Review your 100 journal charts before saving another.'});
        if(req.headers['content-type']!=='image/png'||!(Number(req.headers['content-length'])<=limit))return send(413,{});
        const parts=[];let size=0;
        for await(const chunk of req){size+=chunk.length;if(size>limit)return send(413,{});parts.push(chunk);}
        const bytes=Buffer.concat(parts);
        if(!chartImageValid(bytes))return send(400,{});
        await mkdir(folder,{recursive:true,mode:0o700});
        const key=randomUUID();
        await writeFile(join(folder,Date.now()+'_'+key+'_'+scope.replace('|','_')+'.png'),bytes,{flag:'wx',mode:0o600});
        return send(201,{id:key});
      }
      const file=files.find(item=>item.id===id);
      if(!file)return send(404,{});
      if(req.method==='DELETE'){await unlink(join(folder,file.name));return send(200,{});}
      if(req.method!=='GET')return send(405,{});
      const bytes=await readFile(join(folder,file.name));
      res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(bytes);
    }catch{send(500,{});}
    finally{if(write)busy=false;}
  };
}
