import {createPortal} from "react-dom";
import {useState,useEffect} from 'react';
import {MagnifyingGlass} from '@phosphor-icons/react';
import {Modal} from './DeskModal';
import {useDisplayTime} from './DisplayTime';

export function ChatManager({chats,busy,update,openChat,lookup,removeChat}){
  const [open,show]=useState(false),[query,search]=useState(''),[archive,filter]=useState(false);
  const [folder,choose]=useState('');
  const [review,focusReview]=useState(false);
  const [edit,editing]=useState(null),[error,report]=useState('');
  const {clockStamp}=useDisplayTime();
  async function change(id,action,value){
    report('');
    try{await update({id,action,value});editing(null);}
    catch(e){report(e.message);}
  }
  const [found,setFound]=useState(null);
  const needle=query.trim().toLowerCase();
  const hits=found?.needle===needle?found.results:{};
  const waiting=needle.length>=2&&found?.needle!==needle;
  useEffect(()=>{
    if(!open||needle.length<2)return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try{
        const {results}=await lookup('chat',{action:'search',query:needle},controller.signal);
        if(!controller.signal.aborted)setFound({needle,results});
      }catch{if(!controller.signal.aborted)setFound({needle,results:{},failed:true});}
    },300);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[open,needle,lookup,chats]);
  const due=chats.filter(c=>c.reviewDue).length;
  const rows=chats.filter(item=>(!folder||item.folder===folder)&&(review?item.reviewDue:!!item.archived===archive)&&(item.title.toLowerCase().includes(needle)||hits[item.id]));
  return <>
    <button aria-label="Manage chats" title="Search and manage chats" onClick={()=>show(true)}><MagnifyingGlass/></button>
    {open&&createPortal(<Modal title="Manage chats" subtitle="Search messages, sources and dates · 50 chats including archives" initialFocus="#chat-filter" onClose={()=>{show(false);editing(null);report('');}}>
      <section className="chat-manager">
        <input id="chat-filter" type="search" maxLength={100} aria-label="Search chat titles and messages" value={query} placeholder="Ticker, strike, words or YYYY-MM-DD" onChange={e=>search(e.target.value)}/>
        <select aria-label="Filter folder" value={folder} onChange={e=>choose(e.target.value)}>
          <option value="">All folders</option>
          {[...new Set(chats.map(c=>c.folder).filter(Boolean))].map(f=><option key={f}>{f}</option>)}
        </select>
        <label><input type="checkbox" disabled={review} checked={archive} onChange={e=>{filter(e.target.checked);editing(null);}}/> Show archived chats</label>
        {(due>0||review)&&<label><input type="checkbox" checked={review} onChange={e=>{focusReview(e.target.checked);editing(null);}}/> Due for review, including archived · {due}</label>}
        {error&&<p role="alert">{error}</p>}
        {waiting&&<small role="status">Searching messages…</small>}
        {found?.needle===needle&&found?.failed&&<p role="alert">Message search unavailable. Showing title matches.</p>}
        {!waiting&&!rows.length&&<p>No matching conversations.</p>}
        {rows.map(c=><article key={c.id}>
          {edit===c.id?<form onSubmit={e=>{e.preventDefault();change(c.id,'rename',e.currentTarget.elements.titleText.value);}}>
            <input name="titleText" aria-label="Chat title" required maxLength={100} defaultValue={c.title}/>
            <button className="text-button" disabled={busy}>Save title</button>
            <button type="button" className="text-button" onClick={()=>editing(null)}>Cancel</button>
          </form>:<>
            {c.archived?<strong>{c.title}</strong>:<button className="text-button" disabled={busy} onClick={()=>{show(false);openChat(c.id);}}>{c.title}</button>}
            <small>{clockStamp(c.updatedAt)} {c.folder&&' · '+c.folder}{c.reviewDue&&' · Due for review'}{c.archived&&' · Archived'}</small>
            <button className="text-button" disabled={busy} onClick={()=>{
              const next=prompt('Folder name, ticker, date or strategy. Clear to remove.',c.folder||'');
              if(next!==null){choose('');change(c.id,'folder',next.trim());}
            }}>Move to folder</button>
            {hits[c.id]?.map(match=>c.archived?<small key={match.index}>{match.text}</small>:
              <button type="button" className="text-button chat-hit" key={match.index} disabled={busy}
                onClick={()=>{show(false);openChat(c.id,match.index);}}>Message {match.index+1} · {match.text}</button>)}
            <div>
              <button className="text-button" disabled={busy} onClick={()=>editing(c.id)}>Rename</button>
              {!c.archived&&<button className="text-button" disabled={busy} onClick={()=>change(c.id,'pin',!c.pinned)}>{c.pinned?'Unpin':'Pin'}</button>}
              <button className="text-button" disabled={busy} onClick={()=>change(c.id,'archive',!c.archived)}>{c.archived?'Restore':'Archive'}</button>
              {c.reviewDue&&<button className="text-button" disabled={busy} onClick={()=>removeChat(c)}>Delete chat</button>}
            </div>
          </>}
        </article>)}
      </section>
    </Modal>,document.body)}
  </>;
}
