import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {mkdir,readFile,writeFile,readdir,unlink,rename} from 'node:fs/promises';

const maxFile=3*1024*1024;
const scopes=new Map([['/api/journal/reviews','journal'],['/api/journal/practice','practice'],['/api/watchlist/boards','watchlists'],['/api/investment-goals','goals'],['/api/saved-news','news'],['/api/transfers/costs','costs']]);
const extensions={png:'89504e470d0a1a0a',jpg:'ffd8ff',pdf:'255044462d'};
const validKey=value=>typeof value==='string'&&value.length>0&&value.length<=1000;
export function reviewFiles(directory){
  const writing=new Set();
  return async function records(req,res,next){
    const {pathname,searchParams}=new URL(req.url,'http://localhost');
    const scope=scopes.get(pathname);
    if(!scope)return next();
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    if(!req.auth?.session)return send(401,{});
    const write=req.method==='POST';
    if(!write&&req.method!=='GET')return send(405,{});
    if(write&&writing.has(scope))return send(409,{message:'Another save is in progress.'});
    if(write)writing.add(scope);
    const base=join(directory,'records-'+scope),index=join(base,'index.json');
    try{
      const state=await readFile(index,'utf8').then(JSON.parse).catch(e=>{
        if(e.code==='ENOENT')return {revision:0,entries:[],files:[]};
        throw e;
      });
      const id=searchParams.get('download');
      if(!write&&!id)return send(200,state);
      if(!write){
        const file=state.files.find(f=>f.id===id);
        if(!file)return send(404,{});
        const bytes=await readFile(join(base,file.id));
        res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store',
          'Content-Disposition':'attachment; filename="desk-'+file.id+'.'+file.ext+'"','X-Content-Type-Options':'nosniff'});
        return res.end(bytes);
      }
      const chunks=[];let total=0;
      for await(const chunk of req){
        total+=chunk.length;
        if(total>maxFile+24000)return send(413,{message:'Use a file up to 3 MB.'});
        chunks.push(chunk);
      }
      const raw=Buffer.concat(chunks);
      const upload=searchParams.get('type');
      let change;
      if(upload)change={key:searchParams.get('key'),revision:searchParams.has('revision')?Number(searchParams.get('revision')):null,label:searchParams.get('label')};
      else{
        if(total>24000||!req.headers['content-type']?.startsWith('application/json'))return send(400,{});
        try{change=JSON.parse(raw.toString());}catch{return send(400,{});}
      }
      if(change?.revision!==state.revision)return send(409,{message:'Records changed elsewhere. Reopen before saving.'});
      const {key,value,remove,label}=change;
      if(!validKey(key))return send(400,{});
      await mkdir(base,{recursive:true,mode:0o700});
      if(upload){
        if(!['journal','costs'].includes(scope)||!Object.hasOwn(extensions,upload)||total>maxFile||
          !raw.toString('hex',0,8).startsWith(extensions[upload])||!label||label.length>120)
          return send(400,{message:'Choose a PNG, JPEG or PDF up to 3 MB.'});
        if(state.files.length>=100||(await readdir(base)).length>102)return send(409,{message:'Attachment limit reached.'});
        const file={key,id:randomUUID(),ext:upload,label,size:total,at:Date.now()};
        await writeFile(join(base,file.id),raw,{mode:0o600,flag:'wx'});
        state.files.push(file);
      }else if(remove){
        const file=state.files.find(f=>f.key===key&&f.id===remove);
        if(!file)return send(404,{});
        state.files=state.files.filter(f=>f!==file);
      }else{
        if(value!==null&&(!value||typeof value!=='object'||Array.isArray(value)||
          Object.keys(value).length>30||Object.values(value).some(v=>typeof v!=='string'||v.length>5000)))return send(400,{message:'Check entry fields and lengths.'});
        if(scope==='watchlists'&&key.startsWith('list-')){
          const before=state.entries.find(row=>row.key===key);
          state.history=[{at:Date.now(),key,before:before?.value,after:value},...state.history||[]].slice(0,150);
        }
        state.entries=state.entries.filter(r=>r.key!==key);
        if(value!==null)state.entries.unshift({key,value,at:Date.now()});
      }
      state.revision++;
      const data=JSON.stringify(state);
      if(state.entries.length>3000||Buffer.byteLength(data)>5e6)return send(409,{message:'Record limit reached.'});
      await writeFile(index+'.tmp',data,{mode:0o600,flush:true});
      await rename(index+'.tmp',index);
      if(remove)await unlink(join(base,remove));
      send(200,state);
    }catch{send(500,{message:'Private records unavailable.'});}
    finally{if(write)writing.delete(scope);}
  };
}
