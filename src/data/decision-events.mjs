import {marketDay} from './calendar.mjs';
import {contractLabel} from './option-chain.mjs';

export function decisionEvents(day,{strategy=[],selections=[],plans=[],alerts=[],ranges=[],local=[],trades=[],matched=[]}){
  const rows=[];
  const add=(at,kind,label,detail)=>{
    if(Number.isFinite(at)&&marketDay(at)===day)rows.push({at,kind,label,detail});
  };
  for(const s of strategy)if(s.qualified)add(s.confirmedAt*1000,'Setup',s.symbol+' · '+s.direction+' retest',s.frame+' · '+s.source);
  for(const r of selections)add(r.at,'Selected',r.label,r.detail);
  for(const p of plans)add(p.created,'Plan',contractLabel(p)+' · '+p.expiry,p.side+' · Entry $'+p.entry+' · Stop $'+p.stop+' · Target $'+p.target);
  for(const a of [...alerts,...local]){
    if(!a?.hit)continue;
    add(a.hit.at,'Alert',a.label,a.field+' '+(a.above?'≥':'≤')+' '+a.target+' · Observed '+a.hit.value+(a.field==='spread'?'%':''));
  }
  for(const a of ranges)if(a.hit)add(a.hit.at,'Alert',a.listing+' · '+a.minutes+'m opening range',a.hit.side+' · $'+a.hit.close);
  const map=new Map(matched.map(m=>[m.id,m.matches])),seen=new Set();
  for(const t of trades){
    const label=t.symbol+' '+t.strike+' '+t.optionType+' · '+t.expiration;
    const count=map.get(t.id);
    const plan=count===1?' · One prior plan':count>1?' · Multiple prior plans':'';
    for(const kind of ['entry','exit']){
      const at=Date.parse(t[kind+'At']),id=t[kind+'ExecutionId'];
      const key=JSON.stringify([t.account,id,kind]);
      if(!Number.isFinite(at)||(id&&seen.has(key)))continue;
      if(id)seen.add(key);
      add(at,'IBKR',label,t.account+' · '+t.position+' '+kind+' $'+t[kind+'Price']+plan);
    }
  }
  return rows.sort((a,b)=>a.at-b.at);
}
