import {marketDay,validDay} from '../src/data/calendar.mjs';
import {deskRecord} from './desk-record.mjs';
import {randomUUID} from 'node:crypto';

export const deskError = (status, message) => Object.assign(new Error(message), {status});
const idPattern = /^[a-f0-9-]{36}$/;

export function lessonFields(value) {
  const fields = {title: 100, rules: 4500, levelMethod: 4500, evidence: 2500};
  return Object.fromEntries(Object.entries(fields).map(([name, limit]) => {
    const field = value?.[name] ?? '';
    if (typeof field !== 'string' || field.length > limit) throw deskError(400, `The lesson’s ${name} is too long or invalid.`);
    return [name, field.trim()];
  }));
}

export function createDeskMemory(db, now, policy) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_conversations (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, updated_at TEXT NOT NULL, turns TEXT NOT NULL
  ); CREATE TABLE IF NOT EXISTS desk_lessons (
    id TEXT PRIMARY KEY, updated_at TEXT NOT NULL, lesson TEXT NOT NULL
  );`);
  const conversations = db.prepare('SELECT id,title,updated_at AS updatedAt FROM desk_conversations ORDER BY updated_at DESC, rowid DESC');
  const read = db.prepare('SELECT id,title,updated_at AS updatedAt,turns FROM desk_conversations WHERE id=?');
  const insert = db.prepare('INSERT INTO desk_conversations VALUES (?,?,?,?)');
  const edit = db.prepare('UPDATE desk_conversations SET turns=?,updated_at=? WHERE id=? AND turns=?');
  const remove = db.prepare('DELETE FROM desk_conversations WHERE id=?');
  const listLessons = db.prepare('SELECT id,updated_at AS updatedAt,lesson FROM desk_lessons ORDER BY updated_at DESC, rowid DESC');
  const putLesson = db.prepare('INSERT INTO desk_lessons VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,lesson=excluded.lesson');
  const removeLesson = db.prepare('DELETE FROM desk_lessons WHERE id=?');
  const flags=deskRecord(db,'chat-flags',{});
  const rename=db.prepare('UPDATE desk_conversations SET title=? WHERE id=?');
  const stamp = () => new Date(now()).toISOString();
  const get = id => {
    const item = typeof id === 'string' && idPattern.test(id) ? read.get(id) : null;
    if (!item) throw deskError(404, 'This conversation could not be found.');
    return {...item, turns: JSON.parse(item.turns)};
  };
  return {
    expireArchived(){
      const {deleteArchivedDays:days}=policy?.read()||{};
      if(![30,90,180,365].includes(days))return 0;
      const at=now(),records={...flags.read()};
      let removed=0;
      for(const {id,updatedAt} of conversations.all()){
        const record=records[id];
        // Only explicit archives with a known archive date are eligible.
        // Existing, automatically hidden and restored chats never qualify.
        if(!record||record.pinned||record.archived!==true||!Number.isSafeInteger(record.archivedAt)||
          !(record.archivedAt>0&&Math.max(record.archivedAt,Date.parse(updatedAt))<at-days*86400000))continue;
        removed+=remove.run(id).changes;
        delete records[id];
      }
      if(removed)flags.save(records);
      return removed;
    },
    list(){
      const {archiveDays:days,reviewDays}=policy?.read()||{};
      const at=now();
      return conversations.all().map(c=>{
        const item={...c,...flags.read()[c.id]};
        if(days&&!item.pinned&&item.archived===undefined&&Date.parse(c.updatedAt)<at-days*86400000)item.archived=true;
        if(reviewDays&&!item.pinned&&Date.parse(c.updatedAt)<at-reviewDays*86400000)item.reviewDue=true;
        return item;
      });
    }, get,
    timeline(day){
      if(!validDay(day))throw deskError(400,'Choose a valid session date.');
      const messages=[];
      for(const {id,title} of conversations.all()){
        get(id).turns.forEach(({question,data},index)=>{
          const at=Date.parse(data?.generatedAt);
          if(!Number.isFinite(at)||marketDay(at)!==day)return;
          const contract=data.sources?.find(s=>s.id==='contract'||s.id==='comparison');
          messages.push({id,index,at,title,question:question.slice(0,160),contract:contract?.title});
        });
      }
      return {day,messages:messages.sort((a,b)=>a.at-b.at).slice(-1000),truncated:messages.length>1000};
    },
    search(query){
      if(typeof query!=='string'||query.length>100||query.trim().length<2)throw deskError(400,'Search for 2–100 characters.');
      const needle=query.trim().toLowerCase();
      const results={};
      for(const {id} of conversations.all()){
        const matches=[];
        const {turns}=get(id);
        for(let index=turns.length-1;index>=0;index--){
          const {question,data}=turns[index];
          const fields=[question,data?.answer?.text,data?.generatedAt,data?.day];
          for(const source of data?.sources||[]){
            fields.push(source.title);
            for(const row of source.rows||[])fields.push(row.title,row.detail);
          }
          const field=fields.find(f=>typeof f==='string'&&f.toLowerCase().includes(needle));
          if(field){
            const start=Math.max(0,field.toLowerCase().indexOf(needle)-36);
            matches.push({index,text:(start?'…':'')+field.slice(start,start+148)});
          }
        }
        if(matches.length)results[id]=matches;
      }
      return results;
    },
    manage({id,action,value}={}){
      get(id);
      if(action==='rename'&&typeof value==='string'&&value.trim()&&value.length<=100){
        rename.run(value.trim(),id);
      }else if(action==='folder'&&typeof value==='string'&&value.length<=50){
        const records=flags.read();
        flags.save({...records,[id]:{...records[id],folder:value.trim()}});
      }else if(['pin','archive'].includes(action)&&typeof value==='boolean'){
        const records=flags.read();
        const change=action==='pin'?{pinned:value}:{archived:value,archivedAt:value?now():null};
        flags.save({...records,[id]:{...records[id],...change}});
      }else throw deskError(400,'Enter a title or choose a valid chat action.');
    },
    append(current, turn) {
      const updatedAt = stamp();
      if (!current) {
        if (conversations.all().length >= 50) throw deskError(409, 'Delete an old chat before starting a new one.');
        const id = randomUUID(), title = turn.question.replace(/\s+/g, ' ').slice(0, 72);
        insert.run(id, title, updatedAt, JSON.stringify([turn]));
        return {id, title, updatedAt, turns: [turn]};
      }
      if (current.turns.length >= 100) throw deskError(409, 'This conversation is full. Start a new chat to continue.');
      const turns = [...current.turns, turn];
      if (!edit.run(JSON.stringify(turns), updatedAt, current.id, JSON.stringify(current.turns)).changes) {
        throw deskError(409, 'This chat changed in another tab. Reopen it and send again.');
      }
      return {...current, updatedAt, turns};
    },
    deleteChat(id) {
      const current=get(id);
      const records={...flags.read()};
      delete records[id];
      flags.save(records);
      remove.run(current.id);
    },
    lessons() { return listLessons.all().map(({id, updatedAt, lesson}) => ({id, updatedAt, ...JSON.parse(lesson)})); },
    saveLesson(value) {
      const lesson = lessonFields(value);
      if (!lesson.title || !(lesson.rules || lesson.levelMethod)) throw deskError(400, 'Add a lesson title and at least one rule or level method.');
      const existing = this.lessons();
      if (value.id && !existing.some(item => item.id === value.id)) throw deskError(404, 'This lesson could not be found.');
      if (!value.id && existing.length >= 30) throw deskError(409, 'Remove an old lesson before adding another.');
      const id = value.id || randomUUID(), updatedAt = stamp();
      putLesson.run(id, updatedAt, JSON.stringify(lesson));
      return {id, updatedAt, ...lesson};
    },
    deleteLesson(id) {
      if (typeof id !== 'string' || !idPattern.test(id) || !removeLesson.run(id).changes) throw deskError(404, 'This lesson could not be found.');
    },
  };
}
