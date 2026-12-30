import {useEffect,useState} from 'react';
import {ArrowDown,ArrowUp,PushPin} from '@phosphor-icons/react';
import {readView,writeView} from './useDeskView';
import {withFlowDestination} from './data/navigation.mjs';
import {primaryGroups} from './DeskRail';

const key='trading-desk.navigation.v1';
const all=primaryGroups.flatMap(([,links])=>links);
const identifiers=all.map(([id])=>id);
export function normalizeMenu(saved){
  const order=withFlowDestination(saved?.order,identifiers);
  const valid=Array.isArray(order)&&order.length===all.length&&
    identifiers.every(id=>order.includes(id))&&Array.isArray(saved.pinned);
  return valid?{order,pinned:identifiers.filter(id=>saved.pinned.includes(id))}:{order:identifiers,pinned:[]};
}
export function readMenu(){return normalizeMenu(readView(key));}
export function restoreMenu(value){
  const menu=normalizeMenu(value);
  save(menu);
  return JSON.stringify(menu)===JSON.stringify(readMenu());
}
function save(value){
  writeView(key,value);
  window.dispatchEvent(new Event('desk:navigation'));
}
function usePreferences(){
  const [value,set]=useState(readMenu);
  useEffect(()=>{
    const update=e=>{if(!e.key||e.key===key)set(readMenu());};
    window.addEventListener('desk:navigation',update);
    window.addEventListener('storage',update);
    return ()=>{window.removeEventListener('desk:navigation',update);window.removeEventListener('storage',update);};
  },[]);
  return value;
}
function groups({order,pinned}){
  const ordered=order.map(id=>all.find(row=>row[0]===id));
  return [['Pinned',ordered.filter(([id])=>pinned.includes(id))],
    ...primaryGroups.map(([name,links])=>[name,ordered.filter(link=>links.includes(link)&&!pinned.includes(link[0]))])]
    .filter(([,links])=>links.length);
}
export function useNavigationGroups(){return groups(usePreferences());}

export function NavigationSettings(){
  const value=usePreferences();
  const {order,pinned}=value;
  function move(id,target){
    const updated=[...order];
    const a=order.indexOf(id),b=order.indexOf(target);
    [updated[a],updated[b]]=[updated[b],updated[a]];
    save({...value,order:updated});
  }
  function pin(id){
    save({...value,pinned:pinned.includes(id)?pinned.filter(item=>item!==id):[...pinned,id]});
  }
  return <section className="workspace-panel" aria-labelledby="menu-settings">
    <h2 id="menu-settings">Menu order</h2>
    <p className="workspace-note">Pin favorites at the top or reorder pages within each group. Saved in this browser.</p>
    {groups(value).map(([name,links])=><div key={name} className="menu-settings">
      <h3>{name}</h3>
      {links.map(([id,label,Icon],i)=><div key={id}>
        <Icon aria-hidden="true"/><span>{label}</span>
        <button type="button" disabled={!i} aria-label={'Move '+label+' up'} onClick={()=>move(id,links[i-1][0])}><ArrowUp/></button>
        <button type="button" disabled={i===links.length-1} aria-label={'Move '+label+' down'} onClick={()=>move(id,links[i+1][0])}><ArrowDown/></button>
        <button type="button" aria-label={'Pin '+label} aria-pressed={pinned.includes(id)} onClick={()=>pin(id)}><PushPin weight={pinned.includes(id)?'fill':'regular'}/></button>
      </div>)}
    </div>)}
    <button className="button" type="button" onClick={()=>save(null)}>Restore menu order</button>
  </section>;
}
