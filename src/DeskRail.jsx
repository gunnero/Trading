import {useEffect,useRef} from 'react';
import {warmPage} from './route-loading';
import {CaretDoubleLeft,CaretDoubleRight,BookmarkSimple,ChartBar,ChatCircleDots,DotsThree,Gear,Newspaper,Notebook,SquaresFour,Stack,Table,UserCircle} from '@phosphor-icons/react';
import './desk-navigation.css';

export function DeskRail({collapsed,toggle,inactive,group,section,watchlistOpen,navigate,openMenu,alerts,portfolioAlerts,search,historyRef}){
  const hover=useRef(null);
  const cancel=()=>clearTimeout(hover.current);
  useEffect(()=>cancel,[]);
  function prepare(id){
    cancel();
    hover.current=setTimeout(()=>warmPage(id),120);
  }
  const label=collapsed?'Expand sidebar':'Collapse sidebar';
  function item(id,label,Icon,count,title=label){
    const active=watchlistOpen?id==='watchlist':section==='news'?id==='markets/news':group===id;
    return <button type="button" aria-label={title} title={title}
      onPointerEnter={event=>{if(!active&&event.pointerType==='mouse')prepare(id);}}
      onPointerLeave={cancel} onFocus={()=>{if(!active)prepare(id);}} onBlur={cancel}
      aria-current={active?'page':undefined} onClick={()=>navigate(id)}>
      <Icon/><span>{label}</span>{count>0&&<small>{count>99?'99+':count}</small>}
    </button>;
  }
  return <nav inert={inactive||undefined} className="desk-rail" aria-label="Main navigation">
    <div className="rail-brand">{!collapsed&&<><ChartBar weight="fill"/>Trading Desk</>}
      <button type="button" className="rail-toggle" aria-label={label} title={label} onClick={toggle} aria-expanded={!collapsed}>
        {collapsed?<CaretDoubleRight/>:<CaretDoubleLeft/>}
      </button>
    </div>
    {search}
    <div className="rail-section">
      <h2>Trading</h2>
      {item('overview','Overview',SquaresFour)}
      {item('options','Options Chain',Table)}
      {item('ask','Ask DESK',ChatCircleDots,section==='ask'?0:alerts)}
      {item('journal','Journal',Notebook)}
    </div>
    <div className="rail-section">
      <h2>Research</h2>
      {item('markets','Markets',ChartBar)}
      {item('watchlist','Watchlist',BookmarkSimple)}
      {item('portfolio','Portfolio',Stack,portfolioAlerts,'Portfolio Manager')}
      {section!=='ask'&&item('markets/news','News',Newspaper)}
    </div>
    <div className="rail-history" ref={historyRef}/>
    <div className="rail-footer">
      {item('settings','Settings',Gear)}
      <button type="button" aria-label="More" title="More, appearance and sign out" onClick={openMenu}
        aria-controls="desk-navigation" aria-haspopup="dialog"><DotsThree weight="bold"/></button>
      <button type="button" aria-label="Account settings" title="Account settings" onClick={()=>navigate('settings/account')}><UserCircle/></button>
    </div>
  </nav>;
}
