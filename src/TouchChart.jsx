import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {HandTap,Check} from '@phosphor-icons/react';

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
  return <>
    <div className="touch-inspector">
      {shown?<><strong>{row.time||row.date}</strong>
        {row.ohlc?<span>O {format(row.ohlc[0])} · H {format(row.ohlc[3])} · L {format(row.ohlc[2])} · C {format(close)}{row.complete===true?'':' · Unconfirmed'}</span>
          :<span>{close.toFixed(3)}%</span>}</>:<span>Touch the plot to inspect a reading.</span>}
    </div>
    {createPortal(<div className="touch-inspect-layer" onPointerDown={e=>{
      if(e.isPrimary){e.currentTarget.setPointerCapture(e.pointerId);point(e);}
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
      <span>{active?inspect?'Drag to inspect':panel==='drawings'?'Tap to draw':'Pinch to zoom · drag to pan':'Scroll the page freely'}</span>
      {available&&<button type="button" className="text-button" aria-pressed={inspect} onClick={()=>setInspect(v=>!v)}>Crosshair</button>}
      <button type="button" className="text-button" aria-pressed={active} onClick={()=>{setActive(value=>!value);setInspect(false);}}>{active?<Check size={17}/>:<HandTap size={17}/>} {active?'Done':'Interact with chart'}</button>
    </div>}
    {touch&&available&&inspect&&<Crosshair key={scope} instance={instance} rows={rows} format={format}/>}
    {children}
  </div>;
}
