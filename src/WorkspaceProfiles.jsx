import {useState} from 'react';
import {readView,writeView} from './useDeskView';
import {useDensity} from './DeskDensity';
import {saveReport} from './DeskLibrary';
import {readMenu,restoreMenu,normalizeMenu} from './NavigationSettings';

const profiles=['Trading','Research','Portfolio'];
const key=name=>'trading-desk.layout-profile.v1.'+name;
function read(name){
  const data=readView(key(name));
  if(Array.isArray(data?.layout)&&data.menu&&['compact','comfortable','extra'].includes(data.density))return data;
  return null;
}

export function WorkspaceProfiles({dashboard}){
  const [density,change]=useDensity();
  const [message,set]=useState('');
  const [confirm,ask]=useState(null);
  function save(name){
    if(read(name)&&confirm!==name){ask(name);set('Save again to replace the '+name+' layout.');return;}
    const profile={density,menu:readMenu(),layout:dashboard.layout};
    writeView(key(name),profile);
    ask(null);
    set(JSON.stringify(read(name))===JSON.stringify(profile)?name+' layout saved.':'This browser could not save the layout.');
  }
  function apply(name){
    const profile=read(name);
    if(!profile){set('Layout unavailable on this browser.');return;}
    const saved=dashboard.save(profile.layout);
    const menu=restoreMenu(profile.menu);
    change(profile.density);
    set(menu&&saved?name+' layout applied.':'Some layout settings could not be saved.');
    ask(null);
  }
  return <section className="workspace-panel" aria-labelledby="layout-profiles">
    <h2 id="layout-profiles">Workspace profiles</h2>
    <p className="workspace-note">Save the current Overview panels, menu and spacing in this browser. Applying a layout replaces these display settings and keeps your trading records and charts.</p>
    {profiles.map(name=><div key={name} className="profile-line">
      <strong>{name}</strong>
      <button type="button" className="button" aria-label={'Save '+name+' layout'} onClick={()=>save(name)}>
        {confirm===name?'Confirm save':read(name)?'Update':'Save'}</button>
      <button type="button" className="button" aria-label={'Apply '+name+' layout'} disabled={!read(name)} onClick={()=>apply(name)}>Apply</button>
    </div>)}
    <div className="record-line">
      <button type="button" className="text-button" onClick={()=>saveReport(JSON.stringify({format:1,menu:readMenu(),density,layout:dashboard.layout}),'desk-display.json','application/json')}>Export display settings</button>
      <label>Import display settings <input type="file" accept="application/json" onChange={async e=>{
        const file=e.target.files?.[0];e.target.value='';
        if(!file)return;
        try{
          if(file.size>32768)throw Error();
          const data=JSON.parse(await file.text());
          if(data?.format!==1||!['comfortable','compact','extra'].includes(data.density)||!Array.isArray(data.layout)||
            !data.menu||!Array.isArray(data.menu.order)||!Array.isArray(data.menu.pinned))throw Error();
          if(!window.confirm('Replace the menu, spacing and Overview layout on this device?'))return;
          const ok=dashboard.save(data.layout)&&restoreMenu(normalizeMenu(data.menu));change(data.density);
          set(ok?'Display settings imported.':'Some settings could not be saved.');
        }catch{set('Choose a valid display settings export.');}
      }}/></label>
    </div>
    <div className="workspace-note" role="status">{message}</div>
  </section>;
}
