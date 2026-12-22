import {randomUUID} from 'node:crypto';
import {deskError} from './desk-memory.mjs';
import {deskRecord} from './desk-record.mjs';

export function deskLibrary(db){
  const record=deskRecord(db,'desk-library',{revision:0,items:[]});
  function update({revision,kind,id,text,title}){
    const current=record.read();
    if(current.revision!==revision)throw deskError(409,'Library changed. Reopen it before editing.');
    if(id&&!current.items.some(item=>item.id===id))throw deskError(404,'Entry no longer exists.');
    const items=current.items.filter(item=>item.id!==id);
    if(kind!=='delete'){
      if(!['Prompt','Conclusion','Term','Preference','Rule'].includes(kind)||typeof text!=='string'||!text.trim()||
        text.length>(kind==='Prompt'?600:6000)||typeof title!=='string'||!title.trim()||title.length>100||items.length>=250)
        throw deskError(400,'Check title and text. The library holds 250 entries.');
      items.unshift({id:id||randomUUID(),kind,text:text.trim(),title:title.trim()});
    }else if(!id)throw deskError(400,'Choose an entry.');
    record.save({items,revision:revision+1});
    return record.read();
  }
  return {read:record.read,update};
}
