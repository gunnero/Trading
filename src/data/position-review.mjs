export function summarizeLots(fills,mid){
  const groups=new Map();
  for(const fill of fills){
    const key=JSON.stringify([fill.account,fill.position]);
    if(!groups.has(key))groups.set(key,{key,account:fill.account,side:fill.position,open:[],closed:[]});
    if(fill.exitAt&&Number.isFinite(fill.exitPrice))groups.get(key).closed.push(fill);
    else if(fill.exitAt===null&&fill.exitPrice===null)groups.get(key).open.push(fill);
  }
  return [...groups.values()].map(group=>{
    const {open,closed,side}=group;
    const remaining=open.reduce((sum,t)=>sum+t.quantity,0);
    const exited=closed.reduce((sum,t)=>sum+t.quantity,0);
    const basis=open.reduce((sum,t)=>sum+t.quantity*t.entryPrice,0);
    return {...group,remaining,exited,average:remaining?basis/remaining:null,
      realized:closed.every(t=>Number.isFinite(t.net))?closed.reduce((sum,t)=>sum+t.net,0):null,
      gross:closed.reduce((sum,t)=>sum+t.gross,0),
      commissions:closed.every(t=>Number.isFinite(t.fees))?closed.reduce((sum,t)=>sum+t.fees,0):null,
      unrealized:remaining&&Number.isFinite(mid)?(side==='short'?-1:1)*(mid*remaining-basis)*100:null};
  });
}

export function monitoringWarnings(rules,{mid,width,size,minutes,setup}){
  const notices=[];
  if(rules.high>0&&Number.isFinite(mid)&&mid>=rules.high)notices.push('Upper premium reached');
  if(rules.low>0&&Number.isFinite(mid)&&mid<=rules.low)notices.push('Lower premium reached');
  if(rules.width>0&&Number.isFinite(width)&&width>=rules.width)notices.push('Spread limit');
  if(rules.size>0&&Number.isFinite(size)&&size<rules.size)notices.push('Displayed size below limit');
  if(rules.minutes>0&&Number.isFinite(minutes)&&minutes>=rules.minutes)notices.push('Time reminder');
  if(rules.setup&&setup&&setup!==rules.setup)notices.push('Setup changed');
  return notices;
}
