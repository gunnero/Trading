import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {HandTap,Check,CaretLeft,CaretRight} from '@phosphor-icons/react';

function Crosshair({instance,rows,format}){
  const [anchor,choose]=useState(null),[,update]=useState(0);
  const index=rows.findIndex(r=>(r.timestamp??r.date)===anchor);
  const row=rows[index];
  useEffect(()=>{
    let frame;
    const refresh=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>update(v=>v+1));};
    instance.on('rendered',refresh);
    return ()=>{instance.off('rendered',refresh);cancelAnimationFrame(frame);};
  },[instance]);
  function point(event){
    if(!event.isPrimary||instance.isDisposed())return;
    const rect=instance.getDom().getBoundingClientRect();
    const pixel=[event.clientX-rect.left,event.clientY-rect.top];
    if(!instance.containPixel({gridIndex:0},pixel))return;
    const position=instance.convertFromPixel({gridIndex:0},pixel);
    const selected=rows[Math.round(position?.[0])];
    choose(selected?.timestamp??selected?.date??null);
  }
  if(instance.isDisposed())return null;
  const close=row?.ohlc?.[1]??row?.price;
  const pos=Number.isFinite(close)?instance.convertToPixel({gridIndex:0},[index,close]):null;
  const shown=pos?.every(Number.isFinite)&&instance.containPixel({gridIndex:0},pos);
  function step(direction,edge=false){
    if(instance.isDisposed())return;
    const first=edge||!shown?(direction>0?0:rows.length-1):index+direction;
    for(let i=first;i>=0&&i<rows.length;i+=direction){
      const next=rows[i],value=next.ohlc?.[1]??next.price;
      if(!Number.isFinite(value))continue;
      const xy=instance.convertToPixel({gridIndex:0},[i,value]);
      if(xy?.every(Number.isFinite)&&instance.containPixel({gridIndex:0},xy)){
        choose(next.timestamp??next.date);break;
      }
    }
  }
  function keyboard(e){
    if(e.defaultPrevented||e.isComposing||e.metaKey||e.ctrlKey||e.altKey)return;
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();
    step(e.key==='ArrowLeft'||e.key==='End'?-1:1,e.key==='Home'||e.key==='End');
  }
  return <>
    <div className="touch-inspector" role="group" aria-label="Chart readings" onKeyDown={keyboard}>
      <button type="button" aria-label="Previous visible reading" onClick={()=>step(-1)}><CaretLeft/></button>
      <div role="status" aria-atomic="true">
      {shown?<><strong>{row.time||row.date}</strong>
        {row.ohlc?<span>O {format(row.ohlc[0])} · H {format(row.ohlc[3])} · L {format(row.ohlc[2])} · C {format(close)}{row.complete===true?'':' · Unconfirmed'}</span>
          :<span>{close.toFixed(3)}%</span>}</>:<span>Touch the plot or use the arrows.</span>}
      </div>
      <button type="button" aria-label="Next visible reading" onClick={()=>step(1)}><CaretRight/></button>
    </div>
    {createPortal(<div className="touch-inspect-layer" onPointerDown={e=>{
      if(e.isPrimary){
        // Synthetic or cancelled touch events can lose capture before dispatch.
        try{e.currentTarget.setPointerCapture(e.pointerId);}catch{}
        point(e);
      }
    }} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))point(e);}}>
      {shown&&<><i style={{left:pos[0]}}/><i style={{top:pos[1]}}/></>}
    </div>,instance.getDom().parentElement)}
  </>;
}

export function TouchChart({scope,panel,children,instance,rows,format}){
  const [touch,setTouch]=useState(()=>matchMedia('(pointer:coarse)').matches);
  const [active,setActive]=useState(false);
  const [inspect,setInspect]=useState(false);
  useEffect(()=>{const query=matchMedia('(pointer:coarse)'),update=()=>setTouch(query.matches);query.addEventListener('change',update);return()=>query.removeEventListener('change',update);},[]);
  useEffect(()=>{setActive(false);setInspect(false);},[scope]);
  useEffect(()=>{if(panel==='drawings'||panel==='navigation'){setActive(true);setInspect(false);}},[panel]);
  const available=active&&panel!=='drawings'&&instance&&!instance.isDisposed()&&rows?.length>0;
  return <div className="touch-chart-shell" data-touch-active={!touch||active}>
    {touch&&<div className="touch-chart-control">
      <span>{active&&available&&inspect?'Drag to inspect':active?panel==='drawings'?'Tap to draw':'Pinch to zoom · drag to pan':'Scroll the page freely'}</span>
      {available&&<button type="button" className="text-button" aria-pressed={inspect} onClick={()=>setInspect(v=>!v)}>Crosshair</button>}
      <button type="button" className="text-button" aria-pressed={active} onClick={()=>{setActive(value=>!value);setInspect(false);}}>{active?<Check size={17}/>:<HandTap size={17}/>} {active?'Done':'Interact with chart'}</button>
    </div>}
    {touch&&available&&inspect&&<Crosshair key={scope} instance={instance} rows={rows} format={format}/>}
    {children}
  </div>;
}
