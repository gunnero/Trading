import {useState} from 'react';
import {ArrowUp,ArrowDown} from '@phosphor-icons/react';
import {Modal} from './DeskModal';
import {readView,writeView} from './useDeskView';
import './dashboard-layout.css';

const key='trading-desk.overview-layout.v1';
const widths={full:'Full width',half:'Half width'};
const panels=new Map([
  ['markets',['Market ticker',widths,'full']],
  ['move',['Daily move',widths,'full']],
  ['chart',['Chart and order flow',{short:'Short chart',standard:'Standard chart',tall:'Tall chart'},'standard']],
  ['setup',['Break and retest',widths,'half']],
  ['briefing',['Session briefing',widths,'half']],
  ['watch',['Watchlist activity',{3:'3 movers',5:'5 movers',10:'10 movers'},'5']]
]);

function normalize(rows){
  const unique=new Map();
  for(const row of Array.isArray(rows)?rows:[]){
    if(!panels.has(row?.id)||unique.has(row.id))continue;
    const [,sizes,size]=panels.get(row.id);
    unique.set(row.id,{id:row.id,visible:row.visible!==false,size:Object.keys(sizes).includes(row.size)?row.size:size});
  }
  for(const [id,[,,size]] of panels)if(!unique.has(id))unique.set(id,{id,size,visible:true});
  if(![...unique.values()].some(row=>row.visible))unique.get('chart').visible=true;
  return [...unique.values()];
}

export function useDashboardLayout(){
  const [layout,setLayout]=useState(()=>normalize(readView(key)));
  function save(rows){
    const next=normalize(rows);
    setLayout(next);
    writeView(key,next);
    return JSON.stringify(readView(key))===JSON.stringify(next);
  }
  return {layout,save};
}

export function LayoutEditor({layout,onSave,onClose}){
  const [rows,set]=useState(layout);
  function update(id,change){set(rows.map(row=>row.id===id?{...row,...change}:row));}
  function shift(index,delta){
    const next=rows.slice();
    next.splice(index+delta,0,...next.splice(index,1));
    set(next);
  }
  return <Modal title="Customize Overview" subtitle="Choose panels, sizes and order for this browser." className="layout-editor" onClose={onClose}>
    <div className="layout-fields">
      {rows.map(({id,visible,size},i)=>{
        const [name,options]=panels.get(id);
        return <div className="layout-option" key={id}>
          <label><input type="checkbox" checked={visible} onChange={e=>update(id,{visible:e.target.checked})}/>{name}</label>
          <select aria-label={name+' size'} disabled={!visible} value={size} onChange={e=>update(id,{size:e.target.value})}>
            {Object.entries(options).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
          <button className="icon-button" disabled={!i} aria-label={'Move '+name+' up'} onClick={()=>shift(i,-1)}><ArrowUp size={18}/></button>
          <button className="icon-button" disabled={i===rows.length-1} aria-label={'Move '+name+' down'} onClick={()=>shift(i,1)}><ArrowDown size={18}/></button>
        </div>;
      })}
      <p>Place two half-width panels together to show them side by side on wide screens. Focus mode always shows the chart.</p>
      {!rows.some(r=>r.visible)&&<p role="alert">Keep at least one panel visible.</p>}
      <div className="layout-actions">
        <button className="text-button" onClick={()=>set(normalize([]))}>Restore defaults</button>
        <button className="button secondary" onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={!rows.some(r=>r.visible)} onClick={()=>onSave(rows)}>Save layout</button>
      </div>
    </div>
  </Modal>;
}

export function DashboardLayout({layout,focused,children}){
  const shown=layout.filter(p=>p.visible||(focused&&p.id==='chart'));
  return <div className="desk-panels">
    {shown.map(({id,size})=><div key={id} data-panel={id} data-size={size}
      className={['setup','briefing'].includes(id)?'overview-support':id==='markets'?'page-market-context':undefined}>
      {children[id]}
    </div>)}
  </div>;
}
