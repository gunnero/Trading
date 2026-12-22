import {formatPrice} from './data/market';

export function LineTools({item,x,y,x2,y2,style,hit,formatValue,project}){
  const [a,b]=item.points;
  const delta=b.price-a.price,angle=Math.atan2(y2-y,x2-x);
  const label=(text,at)=><text x={Math.min(x,x2)+4} y={at-4} className="drawing-level-label" fill={item.color} pointerEvents="none">{text}</text>;
  const line=(ya,yb,stroke=item.color)=><>
    <line x1={x} y1={ya} x2={x2} y2={yb} {...style} stroke={stroke}/>
    <line x1={x} y1={ya} x2={x2} y2={yb} {...hit}/>
  </>;
  if(item.variant==='fib')return [0,.236,.382,.5,.618,.786,1].map(ratio=>{
    const at=y2+(y-y2)*ratio;
    return <g key={ratio}>{line(at,at)}{label(Math.round(ratio*1000)/10+'% · '+formatValue(b.price-delta*ratio),at)}</g>;
  });
  if(item.variant==='position'){
    const multiple=item.factor??2,target=a.price-delta*multiple,ty=project(target);
    return <>
      {line(y,y)}{label('Entry '+formatValue(a.price),y)}
      {line(y2,y2,'var(--red)')}{label('Stop '+formatValue(b.price),y2)}
      {line(ty,ty,'var(--green)')}{label(multiple+'R '+formatValue(target),ty)}
    </>;
  }
  const gap=item.variant==='channel'?project(a.price*(1+(item.factor??.1)/100))-y:0;
  return <>
    {line(y,y2)}
    {item.variant==='channel'&&line(y+gap,y2+gap)}
    {item.variant==='arrow'&&<path d="M-12,-5 L0,0 L-12,5" {...style} transform={'translate('+x2+' '+y2+') rotate('+(angle*180/Math.PI)+')'}/>}
    {item.variant==='measure'&&label((delta>0?'+':'')+formatPrice(delta)+(a.price?' · '+(100*delta/Math.abs(a.price)).toFixed(2)+'%':'')+
      ' · '+Math.round(Math.abs(b.time-a.time)/60)+' min',(y+y2)/2)}
  </>;
}
