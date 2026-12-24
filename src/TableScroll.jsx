import {useEffect,useRef} from 'react';
import './table-scroll.css';

// Grouped, chronological and comparison tables keep their own row semantics.
// Reposition only after an explicit sort or filter, never on a data refresh.
export function TableScroll({label,className='',children,resetOn,cardLayout=false}){
  const ref=useRef(null);
  useEffect(()=>{
    const region=ref.current;
    if(resetOn!==undefined)region.scrollTop=0;
  },[resetOn]);
  return <div className={'table-scroll-region '+className} ref={ref} tabIndex={0}
    role="region" aria-label={label} data-cards={cardLayout||undefined}>{children}</div>;
}
