import {SkipContent} from './SkipContent';
import {SquaresFour,Table,ChatCircleDots,Notebook,Stack} from '@phosphor-icons/react';
import './phone-bar.css';

const links=[['overview','Overview',SquaresFour],['options','Options',Table],['ask','Ask DESK',ChatCircleDots],['journal','Journal',Notebook],['portfolio','Portfolio',Stack]];
export function PhoneBar({navigate,group,section}){
  return <><SkipContent/><nav className="phone-bar" aria-label="Quick navigation">{links.map(([key,title,Icon])=>{
    const active=key===group||key===section;
    return <button key={key} type="button" aria-label={'Go to '+title} onClick={()=>navigate(key)} aria-current={active?'page':undefined}>
      <Icon size={20} weight={active?'fill':'regular'}/>{title}
    </button>;
  })}</nav></>;
}
