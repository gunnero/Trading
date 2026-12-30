import {SkipContent} from './SkipContent';
import {useEffect,useRef} from 'react';
import {warmPage} from './route-loading';
import {CaretDoubleLeft,CaretDoubleRight,BookmarkSimple,ChartLine,ChartBar,ChatCircleDots,DotsThree,Gear,Newspaper,Notebook,SquaresFour,Stack,Table,UserCircle} from '@phosphor-icons/react';
import './desk-navigation.css';

export const primaryGroups=[
  ['Trading',[
    ['overview','Overview',SquaresFour],['options','Options Chain',Table],['options/flow','Options Flow',ChartLine],
    ['ask','Ask DESK',ChatCircleDots],['journal','Journal',Notebook]
  ]],
  ['Research',[
    ['markets','Markets',ChartBar],['watchlist','Watchlist',BookmarkSimple],
    ['portfolio','Portfolio',Stack,'Portfolio Manager'],['markets/news','News',Newspaper]
  ]]
];
export function activeDestination(group,section,watchlistOpen){
  return watchlistOpen?'watchlist':section==='news'?'markets/news':group;
}

export function DeskRail({groups,collapsed,toggle,inactive,group,section,watchlistOpen,navigate,openMenu,alerts,portfolioAlerts,search,historyRef}){
  const hover=useRef(null);
  const cancel=()=>clearTimeout(hover.current);
  useEffect(()=>cancel,[]);
  function prepare(id){
    cancel();
    hover.current=setTimeout(()=>warmPage(id==='options/flow'?'options':id),120);
  }
  const label=collapsed?'Expand sidebar':'Collapse sidebar';
  function item(id,label,Icon,count,title=label){
    const active=activeDestination(group,section,watchlistOpen)===id;
    return <button key={id} type="button" aria-label={title} title={title}
      onPointerEnter={event=>{if(!active&&event.pointerType==='mouse')prepare(id);}}
      onPointerLeave={cancel} onFocus={()=>{if(!active)prepare(id);}} onBlur={cancel}
      aria-current={active?'page':undefined} onClick={()=>navigate(id)}>
      <Icon/><span>{label}</span>{count>0&&<small>{count>99?'99+':count}</small>}
    </button>;
  }
  return <>{!inactive&&<SkipContent/>}<nav inert={inactive||undefined} className="desk-rail" aria-label="Main navigation">
    <div className="rail-brand">{!collapsed&&<><ChartBar weight="fill"/>Trading Desk</>}
      <button type="button" className="rail-toggle" aria-label={label} title={label} onClick={toggle} aria-expanded={!collapsed}>
        {collapsed?<CaretDoubleRight/>:<CaretDoubleLeft/>}
      </button>
    </div>
    {search}
    {groups.map(([name,links])=><div className="rail-section" key={name}>
      <h2>{name}</h2>
      {links.map(([id,label,Icon,title])=>item(id,label,Icon,
        id==='portfolio'?portfolioAlerts:id==='ask'&&section!=='ask'?alerts:0,title))}
    </div>)}
    <div className="rail-history" ref={historyRef}/>
    <div className="rail-footer">
      {item('settings','Settings',Gear)}
      <button type="button" aria-label="More" title="More, appearance and sign out" onClick={openMenu}
        aria-controls="desk-navigation" aria-expanded={inactive} aria-haspopup="dialog"><DotsThree weight="bold"/></button>
      <button type="button" aria-label="Account settings" title="Account settings" onClick={()=>navigate('settings/account')}><UserCircle/></button>
    </div>
  </nav></>;
}
