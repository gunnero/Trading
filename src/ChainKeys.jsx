import {useLayoutEffect,useRef,useState} from 'react';
import {Keyboard} from '@phosphor-icons/react';
import {closest,positive} from './data/option-chain.mjs';
import {readView,writeView} from './useDeskView';
import {Modal} from './DeskModal';

const key='trading-desk.chain-keys.v1';
export function ChainKeys({root,chain,marketKey,change}){
  const [enabled,enable]=useState(()=>readView(key)!==false);
  const [help,show]=useState(false);
  const pending=useRef(null);
  useLayoutEffect(()=>{
    function focus(strike,right){
      const buttons=root.current.querySelectorAll('.oc-pair button');
      const match=[...buttons].find(b=>Number(b.dataset.strike)===strike&&b.dataset.side===right);
      if(match){
        match.focus({preventScroll:true});
        match.scrollIntoView({block:'center'});
      }
    }
    if(pending.current&&chain.status==='ready'){
      const {id,strike,right}=pending.current;
      pending.current=null;
      if(id===marketKey&&!document.querySelector('dialog[open],[aria-modal=true]'))focus(strike,right);
    }
    if(!enabled)return;
    function keydown(e){
      if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||
        document.querySelector('dialog[open],[aria-modal=true]')||e.target.isContentEditable||
        e.target.closest('input,textarea,select,[role=textbox],[role=slider]'))return;
      const k=e.key.toLowerCase();
      if(k==='q'||k==='s'){
        if(e.repeat)return;
        e.preventDefault();
        const id=k==='q'?'QQQ':'SPY';
        if(id!==marketKey){pending.current=null;change(id);}
        root.current.querySelector('.oc-toolbar')?.scrollIntoView({block:'center'});
        return;
      }
      if(chain.status!=='ready'||!chain.window?.length||chain.cached)return;
      const cell=e.target.closest('.oc-pair button');
      const {strikes,window:visible,stock,expiry}=chain;
      const side=cell?.dataset.side||'C';
      const strike=cell?Number(cell.dataset.strike):visible[Math.floor(visible.length/2)];
      let next=strike,right=side;
      if(k==='a'&&positive(stock?.last))next=closest(strikes,stock.last);
      else if(k==='['||k===']')next=strikes[strikes.indexOf(strike)+(k==='['?-1:1)];
      else if(cell&&['arrowup','arrowdown'].includes(k)){
        const rows=[...root.current.querySelectorAll('.oc-pair button[data-side="'+side+'"]')];
        const step=k==='arrowup'?-1:1;
        const adjacent=rows[rows.indexOf(cell)+step];
        const sort=root.current.querySelector('.oc-table')?.dataset.sort;
        next=adjacent?Number(adjacent.dataset.strike):sort?.includes('-')?null:
          strikes[strikes.indexOf(strike)+step*(sort==='descending'?-1:1)];
      }
      else if(cell&&['arrowleft','arrowright'].includes(k))right=k==='arrowleft'?'C':'P';
      else return;
      e.preventDefault();
      if(!positive(next))return;
      if(visible.includes(next))focus(next,right);
      else if(!e.repeat){
        pending.current={id:marketKey,strike:next,right};
        change(marketKey,expiry,next);
      }
    }
    document.addEventListener('keydown',keydown);
    return ()=>document.removeEventListener('keydown',keydown);
  },[chain,enabled,marketKey,change,root]);
  return <>
    <button className="text-button oc-key-help" onClick={()=>show(true)}><Keyboard size={18}/>Shortcuts</button>
    {help&&<Modal title="Options shortcuts" onClose={()=>show(false)}>
      <div className="oc-key-list">
        <label><input type="checkbox" checked={enabled} onChange={e=>{enable(e.target.checked);writeView(key,e.target.checked);}}/> Enable keyboard shortcuts in this browser</label>
        <p><kbd>Q</kbd> QQQ <kbd>S</kbd> SPY <kbd>A</kbd> Nearest ATM strike</p>
        <p><kbd>[</kbd> Lower strike <kbd>]</kbd> Higher strike</p>
        <p><kbd>↑</kbd> <kbd>↓</kbd> Move between strikes in the table</p>
        <p><kbd>←</kbd> Calls <kbd>→</kbd> Puts <kbd>Enter</kbd> Inspect focused contract</p>
        <small>Shortcuts pause in form fields and dialogs.</small>
      </div>
    </Modal>}
  </>;
}
