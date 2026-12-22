import {createPortal} from "react-dom";
import {useEffect,useRef,useState} from 'react';
import {ChatCircleText,ArrowsLeftRight,Minus} from '@phosphor-icons/react';
import {AskDeskPage} from './DeskAssistant';
import {contractSnapshot} from './data/desk-contract.mjs';
import './floating-desk.css';

export function FloatingDesk({focused=false,context,leg,frame,now,marketKey,desk}){
  const [normal,normalOpen]=useState(null),[left,setLeft]=useState(false);
  const [dock,dockOpen]=useState(true);
  const [wide,setWide]=useState(()=>window.matchMedia('(min-width:1360px)').matches);
  const docked=focused&&wide;
  const open=docked?dock:normal,setOpen=docked?dockOpen:normalOpen;
  useEffect(()=>{
    if(!focused)return;
    const query=window.matchMedia('(min-width:1360px)');
    const update=()=>setWide(query.matches);
    update();dockOpen(true);
    query.addEventListener('change',update);
    return ()=>query.removeEventListener('change',update);
  },[focused]);
  useEffect(()=>{
    // Keep the same composer and draft mounted when undocking.
    if(docked&&normal===null)normalOpen(false);
  },[docked,normal]);
  const trigger=useRef(null),panel=useRef(null);
  function minimize(){
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  }
  useEffect(()=>{
    if(open&&!docked)panel.current?.focus({preventScroll:true});
  },[open]);
  return <>
    <button className={context?'icon-button float-launch':'button secondary'} ref={trigger} aria-label="Floating Ask DESK" title="Floating Ask DESK"  aria-expanded={!!open} onClick={()=>setOpen(!open)}>
      <ChatCircleText size={19}/>{!context&&(focused?(docked&&open?'Hide Ask DESK':'Ask DESK'):'Floating Ask DESK')}
    </button>
    {open!==null&&createPortal(<aside hidden={!open} className="desk-float" data-docked={docked} data-left={!docked&&left} ref={panel}
      aria-label="Floating conversation" tabIndex={-1} onKeyDown={event=>{
        event.stopPropagation();
        if(event.key==='Escape'&&!event.defaultPrevented&&!event.nativeEvent.isComposing)minimize();
      }}>
      <div className="desk-float-tools"><span>{context?.title||'Options Chain · '+marketKey}</span>
        {!docked&&<button title="Switch sides" aria-label="Switch sides" onClick={()=>setLeft(!left)}><ArrowsLeftRight size={18}/></button>}
        <button title="Minimize" aria-label="Minimize Ask DESK" onClick={minimize}><Minus size={18}/></button>
      </div>
      <AskDeskPage {...desk} context={context} visible={open} chartView={{key:marketKey,frame}} selectedLeg={leg?()=>contractSnapshot(leg,frame,now):null} floating/>
    </aside>,document.body)}
  </>;
}
