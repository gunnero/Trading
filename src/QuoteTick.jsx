import {useLayoutEffect,useRef} from 'react';

// The keyed parent identifies the contract and field. No highlight for the
// initial value, a missing reading, a stale interval or a new subscription.
export function QuoteTick({value,at,children}){
  const node=useRef(null),previous=useRef(null);
  useLayoutEffect(()=>{
    const prior=previous.current;
    const current=Number.isFinite(value)&&Number.isFinite(at)?{value,at}:null;
    previous.current=current;
    const el=node.current;
    if(!current){delete el.dataset.tick;return;}
    if(!prior||prior.value===value||at<prior.at||at-prior.at>15000||document.hidden||
      matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    el.dataset.tick=value>prior.value?'up':'down';
  },[at,value]);
  return <span className="oc-tick" ref={node} onAnimationEnd={e=>{delete e.currentTarget.dataset.tick;}}>{children}</span>;
}
