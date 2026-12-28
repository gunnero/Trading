import {useEffect,useRef,useState} from 'react';

// One owner's display preferences in this browser. Never serialize a workspace,
// a trade ticket, quote data or a URL (which may contain private parameters).
const positionKey='trading-desk.position.v1';
export const optionKey='trading-desk.chain.v1';
export function readView(key){
  try{return JSON.parse(localStorage.getItem(key));}catch{return null;}
}
export function writeView(key,value){
  try{localStorage.setItem(key,JSON.stringify(value));}catch{/* Storage is optional. */}
}
export function startPage(){
  return !location.hash&&readView(positionKey)?.page==='options'?'options':null;
}

export function useDeskScroll(section){
  const initial=useRef(undefined);
  if(initial.current===undefined)initial.current=readView(positionKey)||null;
  useEffect(()=>{
    const saved=initial.current;
    if(section!=='options'&&section!=='overview'){
      writeView(positionKey,null);
      initial.current=null;
      return;
    }
    let target=saved?.page===section&&Number.isFinite(saved.y)&&saved.y>0?Math.min(saved.y,1e6):0;
    let observer,timer,frame;
    const save=()=>{if(!document.hidden)writeView(positionKey,{page:section,y:target||Math.round(scrollY)});};
    const stop=()=>{target=0;observer?.disconnect();clearTimeout(timer);};
    const restore=()=>{
      if(!target||document.documentElement.scrollHeight-innerHeight<target)return;
      window.scrollTo(0,target);
      stop();
    };
    const remember=()=>{
      if(target||frame)return;
      frame=requestAnimationFrame(()=>{frame=null;save();});
    };
    const leave=()=>{if(document.hidden)writeView(positionKey,{page:section,y:target||Math.round(scrollY)});};
    const interrupt=()=>{initial.current=null;stop();};
    if(target){
      observer=new ResizeObserver(restore);
      observer.observe(document.body);
      timer=setTimeout(stop,30000);
      restore();
    }
    save();
    const events=['wheel','touchstart','keydown','pointerdown','hashchange'];
    for(const event of events)window.addEventListener(event,interrupt,{passive:true});
    window.addEventListener('scroll',remember,{passive:true});
    document.addEventListener('visibilitychange',leave);
    window.addEventListener('pagehide',save);
    return ()=>{
      stop();cancelAnimationFrame(frame);
      for(const event of events)window.removeEventListener(event,interrupt);
      window.removeEventListener('scroll',remember);
      document.removeEventListener('visibilitychange',leave);
      window.removeEventListener('pagehide',save);
    };
  },[section]);
}

// Daily browser preferences follow the exchange date, including across midnight.
export function useDailyView(key,day){
  const [saved,setSaved]=useState(()=>readView(key));
  useEffect(()=>{
    const sync=e=>{if(!e.key||e.key===key)setSaved(readView(key));};
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[key]);
  return [saved?.day===day?saved.value:null,value=>{
    const next={day,value};
    setSaved(next);
    writeView(key,next);
  }];
}
