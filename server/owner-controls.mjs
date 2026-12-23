import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {deskRecord} from './desk-record.mjs';
import {rehearse} from './recovery-check.mjs';
import {mergeReceipts} from '../src/data/recovery-receipts.mjs';
import {storageReport,retentionUpdate} from './storage-report.mjs';
import {streamExport} from './workspace-export.mjs';

export {rehearse};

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
  const receipts=deskRecord(db,'backup-receipts',[]);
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
        const chunks=[];
        let size=0,action;
        for await(const chunk of req){
          size+=chunk.length;
          if(size>256*1024)return send(413,{});
          chunks.push(chunk);
        }
        try{action=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return send(400,{});}
        if(!action||typeof action.type!=='string')return send(400,{});
        if(action.type!=='receipts'&&size>1024)return send(413,{});
        if(action.type==='revoke'){
          const target=sessions.find(s=>devices.get(s.id)?.ref===action.ref);
          if(!target||target.id===current.id)return send(409,{});
          db.prepare('DELETE FROM sessions WHERE id=?').run(target.id);
          devices.delete(target.id);account.event('session_revoked');
        }else if(action.type==='privacy'&&typeof action.block==='boolean'){
          policy.save({...policy.read(),block:action.block});account.event(action.block?'external_ai_blocked':'external_ai_permitted');
        }else if(action.type==='retention'){
          const next=retentionUpdate(policy.read(),action);
          if(!next)return send(400,{});
          policy.save(next);account.event('history_preferences_changed');
        }else if(action.type==='receipts'){
          const merged=mergeReceipts(receipts.read(),action.items);
          if(!merged||merged.length>5000)return send(400,{message:'Check the release receipts. The import must contain valid, consistent backup confirmations.'});
          receipts.save(merged);
          account.event('backup_receipts_imported');
        }else if(action.type==='check'){
          const previous=checks.read();
          if(checking||previous?.checked>Date.now()-60000)return send(429,{message:'Try again in one minute.'});
          checking=true;
          try{
            const latest=await rehearse(workspace.filename);
            const history=previous?[previous,...previous.history||[]].slice(0,11).map(({history,...check})=>check):[];
            checks.save({...latest,history});
            account.event(latest.failed?'workspace_copy_check_failed':'workspace_copy_verified');
          }finally{checking=false;}
        }else if(action.type==='archive'){
          return await streamExport(account,workspace,res,action.portfolio===true);
        }else if(action.type==='export'){
          const result=await exportRecords(account,workspace);
          account.event('private_records_exported');return send(200,result);
        }else return send(400,{});
      }else if(req.method!=='GET')return send(405,{});
      return send(200,{
        sessions:sessions.filter(s=>devices.has(s.id)).map(({id,...row})=>({...row,...devices.get(id),current:id===current.id})),
        events:db.prepare('SELECT at,event FROM events ORDER BY id DESC LIMIT 100').all(),
        storage:await storageReport(account),privacy:policy.read(),rehearsal:checks.read(),receipts:receipts.read()
      });
    }catch{return send(500,{message:'Unable to complete the account operation.'});}
  };
}
