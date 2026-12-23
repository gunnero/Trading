import {chartActions,chartKeys,chartBindings,chartKeyStorage} from './data/chart-shortcuts.mjs';
import {useEffect,useState} from 'react';
import {readView,writeView} from './useDeskView';
import {primaryGroups} from './DeskRail';

const storage='trading-desk.shortcuts.v1';
const actions=[['commands','Search'],...primaryGroups.flatMap(([,links])=>links),['settings/workspace','Workspace settings']];
const defaults={commands:'K'};
const keys=['K',...Array.from({length:10},(_,i)=>String((i+1)%10))];
const label=code=>code==='K'?'⌘ / Ctrl + K':code?'Ctrl + Shift + '+code:'Off';

function read(){
  const data=readView(storage);
  if(!data||typeof data!=='object'||Array.isArray(data))return defaults;
  const used=new Set();
  for(const [id,value] of Object.entries(data)){
    if(!actions.some(([route])=>id===route)||!keys.includes(value)||used.has(value))return defaults;
    used.add(value);
  }
  return data;
}

function useBindings(){
  const [bindings,set]=useState(read);
  useEffect(()=>{
    const sync=e=>{if(!e.key||e.key===storage)set(read());};
    window.addEventListener('storage',sync);
    window.addEventListener('desk:shortcuts',sync);
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('desk:shortcuts',sync);};
  },[]);
  return bindings;
}

export function useDeskShortcuts(navigate,open){
  const bindings=useBindings();
  useEffect(()=>{
    function handle(e){
      if(e.defaultPrevented||e.isComposing||e.repeat||e.altKey||e.target.isContentEditable||
        e.target.closest?.('input,textarea,select,[role=textbox]')||document.querySelector('dialog[open],[aria-modal=true]'))return;
      let key;
      if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&e.key.toLowerCase()==='k')key='K';
      else if(e.ctrlKey&&e.shiftKey&&!e.metaKey&&/^Digit[0-9]$/.test(e.code))key=e.code.slice(-1);
      if(!key)return;
      const route=Object.keys(bindings).find(id=>bindings[id]===key);
      if(!route)return;
      e.preventDefault();
      if(route==='commands')open('commands');
      else navigate(route);
    }
    window.addEventListener('keydown',handle);
    return ()=>window.removeEventListener('keydown',handle);
  },[navigate,open,bindings]);
  const code=bindings.commands;
  return {hint:code==='K'?(/Mac|iPhone|iPad/.test(navigator.platform)?'⌘K':'Ctrl K'):code?'⌃⇧'+code:'',
    aria:code==='K'?'Meta+K Control+K':code?'Control+Shift+'+code:undefined};
}

function ChartShortcuts(){
  const [assigned,set]=useState(()=>chartBindings(readView(chartKeyStorage)));
  const [error,warn]=useState('');
  function save(next){
    const clean=chartBindings(next);
    writeView(chartKeyStorage,clean);
    set(chartBindings(readView(chartKeyStorage)));
    warn(JSON.stringify(readView(chartKeyStorage))===JSON.stringify(clean)?'':'Chart shortcuts could not be saved in this browser.');
  }
  return <details>
    <summary>Chart shortcuts</summary>
    <p className="workspace-note">Add a letter key while a price or Treasury chart has focus. Standard zoom, arrows, A and Home still work.</p>
    <div className="shortcut-settings">{Object.entries(chartActions).map(([id,[title]])=><label key={id}>{title}
      <select aria-label={title+' chart key'} value={assigned[id]||''} onChange={e=>save({...assigned,[id]:e.target.value})}>
        <option value="">Default only</option>
        {chartKeys.map(key=><option key={key} disabled={key!==assigned[id]&&Object.values(assigned).includes(key)}>{key}</option>)}
      </select>
    </label>)}</div>
    {error&&<p role="alert">{error}</p>}
    <button className="button" type="button" onClick={()=>save({})}>Reset chart shortcuts</button>
  </details>;
}

export function DeskShortcuts(){
  const bindings=useBindings();
  function save(value){
    writeView(storage,value);
    window.dispatchEvent(new Event('desk:shortcuts'));
  }
  function change(id,value){
    const next={...bindings};
    if(value)next[id]=value;
    else delete next[id];
    save(next);
  }
  return <section className="workspace-panel" aria-labelledby="desk-shortcuts">
    <h2 id="desk-shortcuts">Keyboard shortcuts</h2>
    <p className="workspace-note">Shortcuts pause while you type or use a dialog. Turn a shortcut off to assign it elsewhere. Saved in this browser.</p>
    <div className="shortcut-settings">{actions.map(([id,title])=><label key={id}>{title}
      <select aria-label={title+' shortcut'} value={bindings[id]||''} onChange={e=>change(id,e.target.value)}>
        <option value="">Off</option>
        {keys.map(code=><option key={code} value={code} disabled={code!==bindings[id]&&Object.values(bindings).includes(code)}>{label(code)}</option>)}
      </select>
    </label>)}</div>
    <ChartShortcuts/>
    <button type="button" className="button" onClick={()=>save(defaults)}>Restore shortcuts</button>
  </section>;
}
