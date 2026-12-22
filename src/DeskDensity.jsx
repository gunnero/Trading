import {useEffect,useState} from 'react';
import {readView,writeView} from './useDeskView';

const key='trading-desk.compact.v1';
const choices={comfortable:'Comfortable',compact:'Compact',extra:'Extra compact'};
function read(){
  const stored=readView(key);
  if(stored===true)return 'compact';
  return typeof stored==='string'&&Object.hasOwn(choices,stored)?stored:'comfortable';
}
export function useDensity(){
  const [value,set]=useState(read);
  useEffect(()=>{
    const update=e=>{if(!e.key||e.key===key)set(read());};
    window.addEventListener('desk:density',update);
    window.addEventListener('storage',update);
    return ()=>{window.removeEventListener('desk:density',update);window.removeEventListener('storage',update);};
  },[]);
  return [value,next=>{
    writeView(key,next);
    window.dispatchEvent(new Event('desk:density'));
  }];
}
export function DeskDensity(){
  const [value,change]=useDensity();
  return <section className="workspace-panel" aria-labelledby="desk-density">
    <h2 id="desk-density">Display density</h2>
    <p className="workspace-note">Choose spacing across the desk on this browser. Phone controls keep their touch targets.</p>
    <div role="group" aria-label="Desk spacing" className="desk-spacing">
      {Object.entries(choices).map(([id,title])=><button type="button" className="button" key={id}
        aria-pressed={id===value} onClick={()=>change(id)}>{title}</button>)}
    </div>
  </section>;
}
