import {createPortal} from "react-dom";
import {useEffect,useRef,useState} from 'react';
import {ChatCircleText,ArrowsLeftRight,Minus} from '@phosphor-icons/react';
import {AskDeskPage} from './DeskAssistant';
import {contractSnapshot} from './data/desk-contract.mjs';
import './floating-desk.css';

export function FloatingDesk({leg,frame,now,marketKey,desk}){
  const [open,setOpen]=useState(null),[left,setLeft]=useState(false);
  const trigger=useRef(null),panel=useRef(null);
  function minimize(){
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  }
  useEffect(()=>{
    if(open)panel.current?.focus({preventScroll:true});
  },[open]);
  return <>
    <button className="button secondary" ref={trigger} aria-expanded={!!open} onClick={()=>setOpen(!open)}>
      <ChatCircleText size={18}/>Floating Ask DESK
    </button>
    {open!==null&&createPortal(<aside hidden={!open} className="desk-float" data-left={left} ref={panel}
      aria-label="Floating conversation" tabIndex={-1} onKeyDown={event=>{
        event.stopPropagation();
        if(event.key==='Escape'&&!event.defaultPrevented&&!event.nativeEvent.isComposing)minimize();
      }}>
      <div className="desk-float-tools"><span>Options Chain · {marketKey}</span>
        <button title="Switch sides" aria-label="Switch sides" onClick={()=>setLeft(!left)}><ArrowsLeftRight size={18}/></button>
        <button title="Minimize" aria-label="Minimize Ask DESK" onClick={minimize}><Minus size={18}/></button>
      </div>
      <AskDeskPage {...desk} visible={open} chartView={{key:marketKey,frame}} selectedLeg={leg?()=>contractSnapshot(leg,frame,now):null} floating/>
    </aside>,document.body)}
  </>;
}
