import {Fragment,useState} from 'react';
import {ArrowDown,ArrowUp} from '@phosphor-icons/react';
import {readView,writeView} from './useDeskView';
import {Modal} from './DeskModal';
import './dashboard-layout.css';

const key='trading-desk.options-layout.v1';
const names={setup:'Setup checklist',context:'Session context',chain:'Options chain',details:'Selected contract'};
const positions={left:'Left of chain',right:'Right of chain',above:'Above chain',below:'Below chain'};
function normalize(value){
  const order=[...new Set([...(Array.isArray(value?.order)?value.order:[]),...Object.keys(names)])]
    .filter(k=>typeof k==='string'&&Object.hasOwn(names,k));
  return {order,position:Object.hasOwn(positions,value?.position)?value.position:'left',
    setup:value?.setup!==false,context:value?.context!==false};
}

export function useTradingLayout(){
  const [layout,set]=useState(()=>normalize(readView(key)));
  const [draft,edit]=useState(null);
  function shift(index,delta){
    const order=draft.order.slice();
    order.splice(index+delta,0,...order.splice(index,1));
    edit({...draft,order});
  }
  function save(){
    const next=normalize(draft);set(next);writeView(key,next);edit(null);
    return JSON.stringify(next)===JSON.stringify(readView(key));
  }
  const editor=(split,onSave)=><>
    <button className="button secondary" onClick={()=>edit({...layout,split})}>Workspace</button>
    {draft&&<Modal className="layout-editor" title="Trading workspace" subtitle="Choose the reading order and chart position for this browser." onClose={()=>edit(null)}>
      <div className="layout-fields">
        {draft.order.map((k,i)=><div className="layout-option oc-layout" key={k}>
          {k==='setup'||k==='context'?<label><input type="checkbox" checked={draft[k]} onChange={e=>edit({...draft,[k]:e.target.checked})}/>{names[k]}</label>:<strong>{names[k]}</strong>}
          <button className="icon-button" disabled={!i} aria-label={'Move '+names[k]+' up'} onClick={()=>shift(i,-1)}><ArrowUp/></button>
          <button className="icon-button" disabled={i===3} aria-label={'Move '+names[k]+' down'} onClick={()=>shift(i,1)}><ArrowDown/></button>
        </div>)}
        <div className="layout-option oc-layout-chart">
          <label><input type="checkbox" checked={draft.split} onChange={e=>edit({...draft,split:e.target.checked})}/>Underlying chart</label>
          <select aria-label="Chart position" disabled={!draft.split} value={draft.position} onChange={e=>edit({...draft,position:e.target.value})}>
            {Object.entries(positions).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <p>Side-by-side panels stack on smaller screens. Chart visibility follows your saved ticker view.</p>
        <div className="layout-actions">
          <button className="text-button" onClick={()=>edit({...normalize(),split:false})}>Restore defaults</button>
          <button className="button secondary" onClick={()=>edit(null)}>Cancel</button>
          <button className="button primary" onClick={()=>onSave(draft.split,save())}>Save layout</button>
        </div>
      </div>
    </Modal>}
  </>;
  return {layout,editor};
}

export function TradingPanels({layout,children}){
  return layout.order.map(k=>layout[k]===false?null:<Fragment key={k}>{children[k]}</Fragment>);
}
