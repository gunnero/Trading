import {useState} from 'react';
import {readView,writeView} from './useDeskView';
import {useDensity} from './DeskDensity';
import {saveReport} from './DeskLibrary';
import {useAppearance,useColors,saveColors,setAppearance} from './appearance';
import {displayProfile,profiles} from './data/display-profile.mjs';
import {useDisplayTime} from './DisplayTime';
import {readMenu,restoreMenu} from './NavigationSettings';

const shortcutsKey='trading-desk.shortcuts.v1';
const key=name=>'trading-desk.layout-profile.v1.'+name;
function read(name){
  const data=readView(key(name));
  if(Array.isArray(data?.layout)&&data.menu&&['compact','comfortable','extra'].includes(data.density))return data;
  return null;
}

export function WorkspaceProfiles({dashboard,workspace}){
  const theme=useAppearance(),colors=useColors(),{settings}=useDisplayTime();
  const [includeTime,include]=useState(false);
  const [density,change]=useDensity();
  const [message,set]=useState('');
  const [confirm,ask]=useState(null);
  function download(){
    try{
      const menu=readMenu();
      const saved=Object.fromEntries(profiles.map(name=>[name,read(name)]).filter(([,profile])=>profile));
      const portable=displayProfile({format:2,menu,density,layout:dashboard.layout,theme,colors,
        profiles:saved,shortcuts:readView(shortcutsKey)??{commands:'K'},
        ...(includeTime&&{displayTime:settings})},menu.order);
      saveReport(JSON.stringify(portable),'desk-display.json','application/json');
    }catch{set('Check the saved layouts and shortcuts before exporting.');}
  }
  async function upload(event){
    const file=event.target.files?.[0];event.target.value='';
    if(!file)return;
    let data;
    try{
      if(file.size>32768)throw Error();
      data=displayProfile(JSON.parse(await file.text()),readMenu().order);
    }catch{set('Choose a valid display settings export.');return;}
    const modern=data.format===2;
    const description=modern?'Replace the menu, spacing, Overview layout, theme, colors, shortcuts and included profiles on this device?':
      'Replace the menu, spacing and Overview layout on this device?';
    if(!window.confirm(description))return;
    if(!dashboard.save(data.layout)||!restoreMenu(data.menu)){set('Some settings could not be saved. Check browser storage.');return;}
    change(data.density);
    ask(null);
    if(modern){
      setAppearance(data.theme);
      saveColors(data.colors);
      writeView(shortcutsKey,data.shortcuts);
      window.dispatchEvent(new Event('desk:shortcuts'));
      for(const [name,profile] of Object.entries(data.profiles))writeView(key(name),profile);
      const matches=(id,value)=>JSON.stringify(readView(id))===JSON.stringify(value);
      if(!matches(shortcutsKey,data.shortcuts)||!matches('trading-desk.colors.v1',data.colors)||
          !Object.entries(data.profiles).every(([name,profile])=>matches(key(name),profile))){
        set('Some changes apply only to this visit. Check browser storage.');return;
      }
    }
    if(data.displayTime&&window.confirm('Also change your saved workspace clock on all devices to '+data.displayTime.timeZone+' and '+(data.displayTime.hourCycle==='h23'?'24':'12')+'-hour time?')){
      workspace.update(current=>({...current,displayTime:data.displayTime}));
      set('Display settings imported. Check the workspace save indicator for the clock change.');
    }else set('Display settings imported.');
  }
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
    <p className="workspace-note">Move layouts, theme colors and keyboard shortcuts to another browser. Files exclude credentials, account data and private records.</p>
    <label className="record-line"><input type="checkbox" checked={includeTime} onChange={e=>include(e.target.checked)}/> Include time zone and clock format</label>
    <div className="record-line">
      <button type="button" className="text-button" onClick={download}>Export display settings</button>
      <label>Import display settings <input type="file" accept="application/json" onChange={upload}/></label>
    </div>
    <div className="workspace-note" role="status">{message}</div>
  </section>;
}
