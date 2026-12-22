import {useEffect,useRef,useState} from 'react';
import {CornersOut,CornersIn} from '@phosphor-icons/react';

export function MonitorMode(){
  const [active,set]=useState(false);
  const owned=useRef(false);
  function exit(){
    set(false);
    if(owned.current&&document.fullscreenElement===document.documentElement)document.exitFullscreen().catch(()=>{});
    owned.current=false;
  }
  function enter(){
    set(true);
    if(document.fullscreenEnabled&&!document.fullscreenElement){
      owned.current=true;
      document.documentElement.requestFullscreen().catch(()=>{owned.current=false;});
    }
  }
  useEffect(()=>{
    if(!active)return;
    const changed=()=>{if(owned.current&&!document.fullscreenElement)exit();};
    const key=e=>{
      if(e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('dialog[open],[aria-modal=true]'))exit();
    };
    document.addEventListener('fullscreenchange',changed);
    window.addEventListener('keydown',key);
    return ()=>{
      window.removeEventListener('keydown',key);
      document.removeEventListener('fullscreenchange',changed);
      if(owned.current&&document.fullscreenElement===document.documentElement)document.exitFullscreen().catch(()=>{});
      owned.current=false;
    };
  },[active]);
  const label=active?'Exit fullscreen dashboard':'Fullscreen dashboard';
  return <button type="button" className="icon-button desk-focus-button dashboard-monitor" aria-label={label}
    title={label} aria-pressed={active} onClick={active?exit:enter}>
    {active?<CornersIn size={20}/>:<CornersOut size={20}/>}
  </button>;
}
