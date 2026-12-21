import {createPortal} from "react-dom";
import {useState} from 'react';
import {MagnifyingGlass} from '@phosphor-icons/react';
import {Modal} from './DeskModal';
import {useDisplayTime} from './DisplayTime';

export function ChatManager({chats,busy,update,openChat}){
  const [open,show]=useState(false),[query,search]=useState(''),[archive,filter]=useState(false);
  const [edit,editing]=useState(null),[error,report]=useState('');
  const {clockStamp}=useDisplayTime();
  async function change(id,action,value){
    report('');
    try{await update({id,action,value});editing(null);}
    catch(e){report(e.message);}
  }
  const rows=chats.filter(item=>!!item.archived===archive&&item.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <button aria-label="Manage chats" title="Search and manage chats" onClick={()=>show(true)}><MagnifyingGlass/></button>
    {open&&createPortal(<Modal title="Manage chats" subtitle="Search by title · 50 conversations including archives" initialFocus="#chat-filter" onClose={()=>{show(false);editing(null);report('');}}>
      <section className="chat-manager">
        <input id="chat-filter" type="search" aria-label="Search chat titles" value={query} placeholder="Search chat titles" onChange={e=>search(e.target.value)}/>
        <label><input type="checkbox" checked={archive} onChange={e=>{filter(e.target.checked);editing(null);}}/> Show archived chats</label>
        {error&&<p role="alert">{error}</p>}
        {!rows.length&&<p>No matching conversations.</p>}
        {rows.map(c=><article key={c.id}>
          {edit===c.id?<form onSubmit={e=>{e.preventDefault();change(c.id,'rename',e.currentTarget.elements.titleText.value);}}>
            <input name="titleText" aria-label="Chat title" required maxLength={100} defaultValue={c.title}/>
            <button className="text-button" disabled={busy}>Save title</button>
            <button type="button" className="text-button" onClick={()=>editing(null)}>Cancel</button>
          </form>:<>
            {archive?<strong>{c.title}</strong>:<button className="text-button" disabled={busy} onClick={()=>{show(false);openChat(c.id);}}>{c.title}</button>}
            <small>{clockStamp(c.updatedAt)}</small>
            <div>
              <button className="text-button" disabled={busy} onClick={()=>editing(c.id)}>Rename</button>
              {!archive&&<button className="text-button" disabled={busy} onClick={()=>change(c.id,'pin',!c.pinned)}>{c.pinned?'Unpin':'Pin'}</button>}
              <button className="text-button" disabled={busy} onClick={()=>change(c.id,'archive',!archive)}>{archive?'Restore':'Archive'}</button>
            </div>
          </>}
        </article>)}
      </section>
    </Modal>,document.body)}
  </>;
}
