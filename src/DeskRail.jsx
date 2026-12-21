import {ChartBar,ChartLineUp,ChatCircleDots,DotsThree,Gear,House,Notebook,SquaresFour} from '@phosphor-icons/react';
import './desk-navigation.css';

const items=[
  ['overview','Overview',House],
  ['options','Chain',SquaresFour,'Options Chain'],
  ['ask','Ask DESK',ChatCircleDots],
  ['journal','Journal',Notebook],
  ['markets','Markets',ChartLineUp],
];

export function DeskRail({inactive,group,navigate,openMenu,alerts,portfolioAlerts}){
  function item([id,label,Icon,title=label],count){
    return <button key={id} type="button" aria-label={title} title={title}
      aria-current={group===id?'page':undefined} onClick={()=>navigate(id)}>
      <Icon/><span>{label}</span>{count>0&&<small>{Math.min(99,count)}</small>}
    </button>;
  }
  return <nav inert={inactive||undefined} className="desk-rail" aria-label="Main navigation">
    <div className="rail-brand"><ChartBar weight="fill"/>Trading<br/>Desk</div>
    {items.map(entry=>item(entry,entry[0]==='ask'?alerts:0))}
    <button type="button" aria-label="More" onClick={openMenu} aria-controls="desk-navigation" aria-haspopup="dialog"
      className={group!=='settings'&&!items.some(([id])=>group===id)?'rail-more-active':''}>
      <DotsThree weight="bold"/><span>More</span>
      {portfolioAlerts>0&&<small>{Math.min(99,portfolioAlerts)}</small>}
    </button>
    {item(['settings','Settings',Gear])}
  </nav>;
}
