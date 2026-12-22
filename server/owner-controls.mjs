import {randomUUID} from 'node:crypto';
import {DatabaseSync,backup} from 'node:sqlite';
import {join} from 'node:path';
import {mkdtemp,readFile,rm,readdir,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {deskRecord} from './desk-record.mjs';

async function usage(root){
  const result={databases:0,documents:0,recordFiles:0};
  async function visit(directory){
    for(const entry of await readdir(directory,{withFileTypes:true})){
      const file=join(directory,entry.name);
      if(entry.isDirectory()&&directory===root&&entry.name.startsWith('records-'))await visit(file);
      if(!entry.isFile())continue;
      const type=/\.sqlite(?:-wal|-shm)?$/.test(entry.name)?'databases':entry.name.endsWith('.json')?'recordFiles':directory!==root?'documents':null;
      if(type)result[type]+=(await stat(file).catch(()=>null))?.size||0;
    }
  }
  await visit(root);return result;
}

// Reopen a disposable online copy. No original file or managed backup is replaced.
export async function rehearse(filename){
  const dir=await mkdtemp(join(tmpdir(),'desk-check-'));
  const file=join(dir,'copy.sqlite');
  try{
    const source=new DatabaseSync(filename,{readOnly:true});
    try{await backup(source,file);}finally{source.close();}
    const copy=new DatabaseSync(file,{readOnly:true});
    try{
      if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error();
      const {document,revision}=copy.prepare('SELECT document,revision FROM workspace WHERE id=1').get();
      if(!JSON.parse(document)?.preferences)throw Error();
      return {revision,checked:Date.now()};
    }finally{copy.close();}
  }finally{await rm(dir,{recursive:true,force:true});}
}

async function exportRecords(account,workspace){
  const include=['contract-plans','trade-notes','desk-library','chat-flags','decision-log','plan-fill-links','range-alerts',
    'records-journal/index','records-watchlists/index','records-goals/index','records-practice/index','records-news/index'];
  const records={};
  for(const path of include){
    try{records[path]=JSON.parse(await readFile(join(account.directory,path+'.json'),'utf8'));}
    catch(error){if(error.code!=='ENOENT')throw error;}
  }
  const lessons=account.db.prepare('SELECT id,updated_at,lesson FROM desk_lessons').all().map(r=>({...r,lesson:JSON.parse(r.lesson)}));
  const chats=account.db.prepare('SELECT id,title,updated_at,turns FROM desk_conversations').all().map(r=>({...r,turns:JSON.parse(r.turns)}));
  return {format:1,savedAt:new Date().toISOString(),workspace:workspace.read(),records,lessons,chats};
}
export function ownerControls(account,workspace,policy){
  const {db,now}=account,devices=new Map();
  const checks=deskRecord(db,'workspace-check',null);
  let checking=false;
  return async function controls(req,res,next){
    const current=req.auth?.session;
    if(!current)return next();
    const path=new URL(req.url,'http://localhost').pathname;
    const ua=req.headers['user-agent']||'';
    const agent=/Edg\//.test(ua)?'Edge':/Firefox\//.test(ua)?'Firefox':/Chrome\//.test(ua)?'Chrome':/Safari\//.test(ua)?'Safari':'Other browser';
    if(!devices.has(current.id)){
      if(devices.size>=32)devices.delete(devices.keys().next().value);
      devices.set(current.id,{ref:randomUUID(),agent});
    }else devices.get(current.id).agent=agent;
    if(path!=='/api/owner-controls'){
      if(['POST','DELETE'].includes(req.method)&&/^\/api\/(journal\/ibkr|sentiment|portfolio|transfers)\/(login|connect|disconnect|credentials|settings|sources)$/.test(path)){
        res.once('finish',()=>{if(res.statusCode<300)try{account.event('connection_settings_updated');}catch{/* Service closing. */}});
      }
      return next();
    }
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    try{
      const sessions=db.prepare('SELECT id,created,active,expires FROM sessions WHERE expires>? ORDER BY active DESC').all(now());
      for(const s of sessions)if(!devices.has(s.id))devices.set(s.id,{ref:randomUUID(),agent:'Browser not seen since restart'});
      if(req.method==='POST'){
        let body='';
        for await(const chunk of req){body+=chunk;if(body.length>1024)return send(413,{});}
        const action=JSON.parse(body);
        if(action.type==='revoke'){
          const target=sessions.find(s=>devices.get(s.id)?.ref===action.ref);
          if(!target||target.id===current.id)return send(409,{});
          db.prepare('DELETE FROM sessions WHERE id=?').run(target.id);
          devices.delete(target.id);account.event('session_revoked');
        }else if(action.type==='privacy'&&typeof action.block==='boolean'){
          policy.save({...policy.read(),block:action.block});account.event(action.block?'external_ai_blocked':'external_ai_permitted');
        }else if(action.type==='retention'&&[0,1,7,30,null].includes(action.days)&&[0,30,90,180].includes(action.archiveDays)){
          policy.save({...policy.read(),days:action.days,archiveDays:action.archiveDays});account.event('history_preferences_changed');
        }else if(action.type==='check'){
          if(checking||checks.read()?.checked>Date.now()-60000)return send(429,{message:'Try again in one minute.'});
          checking=true;
          try{checks.save(await rehearse(workspace.filename));}finally{checking=false;}
          account.event('workspace_copy_verified');
        }else if(action.type==='export'){
          const result=await exportRecords(account,workspace);
          account.event('private_records_exported');return send(200,result);
        }else return send(400,{});
      }else if(req.method!=='GET')return send(405,{});
      return send(200,{
        sessions:sessions.filter(s=>devices.has(s.id)).map(({id,...row})=>({...row,...devices.get(id),current:id===current.id})),
        events:db.prepare('SELECT at,event FROM events ORDER BY id DESC LIMIT 100').all(),
        storage:await usage(account.directory),privacy:policy.read(),rehearsal:checks.read()
      });
    }catch{return send(500,{message:'Unable to complete the account operation.'});}
  };
}
