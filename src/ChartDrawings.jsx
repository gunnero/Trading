import {drawingCommand,chartKeyStorage} from './data/chart-shortcuts.mjs';
import {readView} from './useDeskView';
import {CaptureChart} from './JournalCharts';
import {LineTools} from './LineTools';
import {LINE_VARIANTS,LINE_FACTORS,translateDrawings,canCopyDrawing} from './data/drawings.mjs';
import {createContext,useContext,useEffect,useId,useRef,useState} from 'react';
import {Cursor,LineSegment,Minus,Rectangle,TextT,ArrowUUpLeft,ArrowUUpRight,Trash,Eye,EyeSlash,PencilSimple,CheckCircle,X} from '@phosphor-icons/react';
import {DRAWING_PALETTE,DRAWING_COLORS,MAX_DRAWINGS,timeIndex,indexTime} from './data/drawings.mjs';
import {Modal} from './DeskModal';
import {useSavedChart} from './ChartSettings';

const DrawingContext=createContext(null),EMPTY=[];
const tools=[['select','Select',Cursor],['horizontal','Horizontal level',Minus],['trend','Trend line',LineSegment],['rectangle','Rectangle',Rectangle],['text','Text note',TextT]];
const toolName=type=>LINE_VARIANTS[type]||tools.find(t=>t[0]===type)?.[1]||type;
export function DrawingProvider({workspace,children}){
  const [history,setHistory]=useState({});
  function change(key,next,action='edit'){
    workspace.update(current=>{
      const before=current.chartDrawings?.[key]||EMPTY,stack=history[key]||{past:[],future:[]};
      let items=next,newStack;
      if(action==='undo'){
        if(!stack.past.length)return current;
        items=stack.past.at(-1);newStack={past:stack.past.slice(0,-1),future:[before,...stack.future].slice(0,30)};
      }else if(action==='redo'){
        if(!stack.future.length)return current;
        items=stack.future[0];newStack={past:[...stack.past,before].slice(-30),future:stack.future.slice(1)};
      }else{
        if(JSON.stringify(before)===JSON.stringify(items))return current;
        newStack={past:[...stack.past,before].slice(-30),future:[]};
      }
      setHistory(previous=>({...previous,[key]:newStack}));
      const chartDrawings={...current.chartDrawings};
      if(items.length)chartDrawings[key]=items;else delete chartDrawings[key];
      return {...current,chartDrawings};
    });
  }
  // Loading another saved revision must not replay undo from the discarded edits.
  useEffect(()=>{if(workspace.status==='loading')setHistory({});},[workspace.status]);
  return <DrawingContext.Provider value={{items:workspace.data.chartDrawings||{},history,change,status:workspace.status}}>{children}</DrawingContext.Provider>;
}

export function DrawingChart({scope,symbol,timeframe,times,instance,formatValue,top=5,bottom=68,children}){
  const store=useContext(DrawingContext),items=store?.items[scope]||EMPTY;
  const {config,set:saveConfig}=useSavedChart(scope),color=config.drawingColor,hidden=!config.drawingsVisible,open=config.panel==='drawings';
  const setColor=drawingColor=>saveConfig({drawingColor}),setHidden=hidden=>saveConfig({drawingsVisible:!hidden});
  const [tool,setTool]=useState('select'),[selected,setSelected]=useState(null),[draft,setDraft]=useState(null),[clear,setClear]=useState(false);
  const [clearedScope,setClearedScope]=useState(null);
  const frame=useRef(null),selectedItem=items.find(item=>item.id===selected),stack=store?.history[scope];
  const editable=items.filter(item=>!item.locked);
  const [copied,setCopied]=useState(null);
  const groups=[...new Set(items.map(item=>item.group).filter(Boolean))].sort((a,b)=>a-b);
  const nextGroup=Array.from({length:MAX_DRAWINGS},(_,i)=>i+1).find(i=>!groups.includes(i));
  const targetScope=interval=>scope.split('|')[0]+'|'+interval;
  function copyTo(target){
    if(!selectedItem||!canCopyDrawing(store.items,target))return;
    const copy={...selectedItem,id:crypto.randomUUID(),locked:undefined,group:undefined};
    if(target===scope){commit([...items,copy]);select(copy.id);}
    else{
      store.change(target,[...(store.items[target]||[]),copy]);
      setCopied({source:selectedItem.id,target});
    }
  }
  const remaining=Math.min(MAX_DRAWINGS-items.length,1000-Object.values(store?.items||{}).reduce((sum,list)=>sum+list.length,0),!items.length&&Object.keys(store?.items||{}).length>=300?0:Infinity);
  useEffect(()=>{setTool('select');setSelected(null);setDraft(null);setClear(false);setClearedScope(null);},[scope]);
  useEffect(()=>{if(!open){setTool('select');setSelected(null);setDraft(null);setClear(false);}},[open]);
  const commit=next=>{setClearedScope(null);store?.change(scope,next);};
  const choose=next=>{setTool(next);setDraft(null);setHidden(false);setClear(false);setSelected(null);};
  const remove=()=>{if(selectedItem?.locked)return;commit(items.filter(item=>item.id!==selected));setSelected(null);};
  const updateSelected=patch=>{if(selectedItem&&(!selectedItem.locked||patch.locked===false))commit(items.map(item=>item.id===selected?{...item,...patch}:item));};
  const select=id=>{setSelected(id);setTool('select');setHidden(false);setDraft(null);if(!open)saveConfig({panel:'drawings'});};
  const focusChart=()=>frame.current?.querySelector('.price-chart')?.focus({preventScroll:true});
  function keydown(event){
    if(event.isComposing||event.target.isContentEditable||event.target.closest('input,textarea,select,.confirm-dialog,[role=textbox]'))return;
    const action=store&&event.target.closest('.price-chart')&&drawingCommand(event,readView(chartKeyStorage));
    if(action){
      event.preventDefault();event.stopPropagation();
      if(action==='undo'||action==='redo'){setDraft(null);store.change(scope,null,action);}
      else if(action==='remove'){if(selectedItem)remove();}
      else if(action==='copy'){if(remaining>0&&selectedItem)copyTo(scope);}
      else if(action==='lock'){if(selectedItem)updateSelected({locked:!selectedItem.locked});}
      else if(action==='visible')setHidden(!hidden);
      else if(action==='select'||remaining>0){
        if(!open)saveConfig({panel:'drawings'});
        choose(action);
      }
      return;
    }
    if(event.key==='Escape'&&(tool!=='select'||draft||selected||clear)){event.preventDefault();event.stopPropagation();choose('select');}
    else if((event.key==='Delete'||event.key==='Backspace')&&selectedItem){event.preventDefault();event.stopPropagation();remove();}
    else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){
      event.preventDefault();event.stopPropagation();setDraft(null);store?.change(scope,null,event.shiftKey?'redo':'undo');
    }
  }
  const instruction=tool==='position'?'Choose an entry and a different stop. Adjust the target after placing. Drawing only.':hidden?'Drawings hidden. Show them to edit.':remaining<=0?'Drawing limit reached. Remove a drawing to add another.':tool==='select'?'Select a drawing to move it; drag its handles to resize.':tool==='horizontal'?'Click or tap the plot to place a price level.':tool==='text'?'Click or tap the plot to place a note, then edit its text.':draft?'Choose the second point. Esc cancels.':'Click or tap two points on the plot. Esc cancels.';
  const unavailable=items.filter(item=>item.type!=='horizontal'&&item.points.some(p=>timeIndex(times,p.time)===null)).length;
  return <div className="drawing-chart" onKeyDownCapture={keydown}>
    {open&&<><div className="drawing-toolbar" role="group" aria-label="Chart drawing tools">
      <span className="drawing-title">Draw</span>
      <div className="drawing-tool-group">{tools.map(([id,label,Icon])=><button key={id} type="button" title={label} aria-label={label} aria-pressed={tool===id} disabled={!store||(remaining<=0&&id!=='select')} onClick={()=>choose(id)}><Icon size={17}/><span>{id==='horizontal'?'Level':id==='trend'?'Trend':id==='text'?'Note':label}</span></button>)}</div>
      <select aria-label="Advanced drawing tool" value={LINE_VARIANTS[tool]?tool:''} disabled={!store||remaining<=0}
        onChange={e=>choose(e.target.value||'select')}>
        <option value="">More tools</option>
        {Object.entries(LINE_VARIANTS).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
      <label className="drawing-color-label"><span className="sr-only">Drawing color</span><select aria-label="Drawing color" disabled={!!selectedItem?.locked} value={selectedItem?.color||color} style={{color:selectedItem?.color||color}} onChange={e=>{setColor(e.target.value);if(draft)setDraft({...draft,color:e.target.value});updateSelected({color:e.target.value});}}>{DRAWING_COLORS.map(value=><option key={value} value={value}>{DRAWING_PALETTE[value]}</option>)}</select></label>
      <CaptureChart key={scope} scope={scope} frame={frame} disabled={!instance||!!draft}/>
      <div className="drawing-tool-group drawing-actions">
        <button type="button" aria-label="Undo drawing" title="Undo drawing (Ctrl / ⌘ Z)" disabled={!stack?.past.length} onClick={()=>{setDraft(null);store.change(scope,null,'undo');}}><ArrowUUpLeft size={17}/></button>
        <button type="button" aria-label="Redo drawing" title="Redo drawing (Ctrl / ⌘ Shift Z)" disabled={!stack?.future.length} onClick={()=>{setDraft(null);store.change(scope,null,'redo');}}><ArrowUUpRight size={17}/></button>
        <button type="button" aria-label={hidden?'Show drawings':'Hide drawings'} title={hidden?'Show drawings':'Hide drawings'} aria-pressed={hidden} disabled={!items.length} onClick={()=>{setHidden(!hidden);setDraft(null);setTool('select');}}>{hidden?<EyeSlash size={17}/>:<Eye size={17}/>}</button>
        <button type="button" aria-label="Delete selected drawing" title="Delete selected drawing (Delete)" disabled={!selectedItem||selectedItem.locked} onClick={remove}><Trash size={17}/></button>
      </div>
    </div>
    <div className="drawing-hint"><span role="status">{instruction}</span><span>{items.length}/{MAX_DRAWINGS} · {symbol} {timeframe} · {store?.status==='local'?'Window only':store?.status==='saved'?'Saved':store?.status==='pending'||store?.status==='saving'?'Saving…':'Not saved'}</span></div>
    {!!items.length&&<div className="drawing-selection">
      <select aria-label="Select drawing" value={selectedItem?.id||''} onChange={e=>select(e.target.value)}><option value="">Your drawings ({items.length})</option>{items.map((item,i)=><option value={item.id} key={item.id}>{i+1}. {item.locked?'Locked · ':''}{item.group?'G'+item.group+' · ':''}{toolName(item.variant||item.type)} · {item.type==='text'?item.text:formatValue(item.points[0].price)}</option>)}</select>
      {selectedItem&&<>
        <button type="button" onClick={()=>updateSelected({locked:!selectedItem.locked})}>{selectedItem.locked?'Unlock drawing':'Lock drawing'}</button>
        <button type="button" disabled={!remaining} onClick={()=>copyTo(scope)}>Duplicate drawing</button>
        <select aria-label="Drawing group" value={selectedItem.group||''} disabled={!!selectedItem.locked}
          onChange={e=>updateSelected({group:Number(e.target.value)||undefined})}>
          <option value="">Ungrouped</option>
          {groups.map(group=><option value={group} key={group}>Group {group}</option>)}
          {nextGroup&&<option value={nextGroup}>New group</option>}
        </select>
        <select aria-label="Copy drawing to timeframe" value="" onChange={e=>copyTo(targetScope(e.target.value))}>
          <option disabled value="">Copy to…</option>
          {['2m','5m','15m','30m','1h','4h','D','W','M'].filter(interval=>targetScope(interval)!==scope)
            .map(interval=><option disabled={!canCopyDrawing(store.items,targetScope(interval))} key={interval}>{interval}</option>)}
        </select>
        {copied?.source===selectedItem.id&&<span role="status">Independent copy added to {copied.target.replace('|',' ')}</span>}
        {selectedItem.group&&items.some(item=>item.group===selectedItem.group&&item.locked)&&<span>Unlock all group members to move together.</span>}
      </>}
      {!selectedItem?.locked&&selectedItem?.type==='text'&&<NoteEditor key={selectedItem.id+selectedItem.text} item={selectedItem} onSave={text=>updateSelected({text})}/>}
      {!selectedItem?.locked&&selectedItem?.type==='horizontal'&&<LevelEditor key={selectedItem.id+selectedItem.points[0].price} value={selectedItem.points[0].price} onSave={price=>updateSelected({points:[{...selectedItem.points[0],price}]})}/>}
      {!selectedItem?.locked&&LINE_FACTORS[selectedItem?.variant]&&<label>{selectedItem.variant==='channel'?'Channel offset':'Target multiple'}
        <select value={selectedItem.factor??(selectedItem.variant==='channel' ? .1 : 2)} onChange={e=>updateSelected({factor:Number(e.target.value)})}>
          {LINE_FACTORS[selectedItem.variant].map(n=><option key={n} value={n}>{n}{selectedItem.variant==='channel'?'%':'R'}</option>)}
        </select></label>}
      {selectedItem&&<span>{toolName(selectedItem.variant||selectedItem.type)} · {selectedItem.points.map(p=>formatValue(p.price)).join(' → ')}</span>}
      <button type="button" disabled={!editable.length} onClick={()=>setClear(true)}>Clear drawings</button>
    </div>}
    {clear&&!!items.length&&<Modal title="Clear drawings?" className="edit-dialog confirm-dialog" initialFocus=".cancel-clear" onClose={()=>setClear(false)}>
      <div className="confirmation-body"><span className="confirmation-icon"><PencilSimple size={32}/></span>
        <h3>{scope.replace('|',' · ')}</h3><p>Remove {editable.length} unlocked {editable.length===1?'drawing':'drawings'} from this chart? You can undo this change.</p></div>
      <div className="edit-footer"><button className="button outline cancel-clear" onClick={()=>setClear(false)}>Cancel</button>
        <button className="button clear-confirm" onClick={()=>{commit(items.filter(item=>item.locked));setSelected(null);setDraft(null);setTool('select');setClear(false);setClearedScope(scope);}}>Clear drawings</button></div>
    </Modal>}
    {clearedScope===scope&&!items.length&&!!stack?.past.length&&<div className="drawings-cleared"><span role="status"><CheckCircle size={17}/>Drawings cleared</span>
      <button type="button" onClick={()=>{store.change(scope,null,'undo');setClearedScope(null);}}>Undo</button>
      <button type="button" aria-label="Dismiss drawing notice" onClick={()=>setClearedScope(null)}><X size={15}/></button></div>}
    </>}{!!unavailable&&<p className="drawing-history-note">{unavailable} drawing{unavailable===1?' is':'s are'} outside the loaded history; saved anchors are retained.</p>}
    <div className="drawing-chart-frame" ref={frame} onPointerDownCapture={event=>{if(!event.target.closest('.drawing-overlay'))setSelected(null);}}>
      {children}
      <DrawingOverlay instance={instance} times={times} items={items} tool={tool} color={color} selected={selected} hidden={hidden} draft={draft} setDraft={setDraft} select={select} top={top} bottom={bottom} formatValue={formatValue} focusChart={focusChart} onCommit={item=>{commit([...items,item]);select(item.id);}} onEdit={commit}/>
    </div>
  </div>;
}

function NoteEditor({item,onSave}){
  const [text,setText]=useState(item.text);
  const save=()=>{const next=text.trim();if(next&&next!==item.text)onSave(next);else setText(item.text);};
  return <input aria-label="Drawing note text" value={text} maxLength={120} onChange={e=>setText(e.target.value)} onBlur={save} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();save();}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setText(item.text);}}}/>;
}

function LevelEditor({value,onSave}){
  const [text,setText]=useState(String(+value.toFixed(6)));
  function save(){const next=Number(text);if(text.trim()&&Number.isFinite(next)&&Math.abs(next)<=1e9&&next!==+value.toFixed(6))onSave(next);else setText(String(+value.toFixed(6)));}
  return <label>Price <input aria-label="Drawing level price" type="number" step="any" value={text} onChange={e=>setText(e.target.value)} onBlur={save} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();save();}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setText(String(+value.toFixed(6)));}}}/></label>;
}

function DrawingOverlay({instance,times,items,tool,color,selected,hidden,draft,setDraft,select,top,bottom,formatValue,focusChart,onCommit,onEdit}){
  const [,redraw]=useState(0),[editing,setEditing]=useState(null),gesture=useRef(null),svg=useRef(null),clip=useId().replaceAll(':','');
  useEffect(()=>{
    if(!instance)return;let raf;
    const render=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>redraw(x=>x+1));};
    instance.on('rendered',render);render();
    return()=>{instance.off('rendered',render);cancelAnimationFrame(raf);};
  },[instance]);
  function cancel(){
    gesture.current=null;
    setEditing(null);
  }
  useEffect(()=>{cancel();},[tool,hidden,times[0],times.at(-1)]);
  useEffect(()=>{
    // A second finger can land outside the drawing overlay. Abandon the
    // uncommitted drag or tap before its primary pointer is released.
    function interrupt(event){
      if(!gesture.current)return;
      if(event.type==='pointerdown'&&event.isPrimary)return;
      if(event.type==='visibilitychange'&&!document.hidden)return;
      cancel();
    }
    window.addEventListener('pointerdown',interrupt,true);
    window.addEventListener('blur',interrupt);
    window.addEventListener('pagehide',interrupt);
    document.addEventListener('visibilitychange',interrupt);
    return ()=>{
      window.removeEventListener('pointerdown',interrupt,true);
      window.removeEventListener('blur',interrupt);
      window.removeEventListener('pagehide',interrupt);
      document.removeEventListener('visibilitychange',interrupt);
    };
  },[]);
  if(!instance||instance.isDisposed())return null;
  const width=instance.getWidth(),height=instance.getHeight(),left=10,right=width-68,base=height-bottom;
  const xy=point=>{
    const index=timeIndex(times,point.time);if(index===null)return null;
    return instance.convertToPixel({gridIndex:0},[index,point.price]);
  };
  function pointAt(event){
    const box=svg.current.getBoundingClientRect(),x=Math.max(left,Math.min(right,event.clientX-box.left)),y=Math.max(top,Math.min(base,event.clientY-box.top));
    const point=instance.convertFromPixel({gridIndex:0},[x,y]);
    if(!point?.every(Number.isFinite))return null;
    const index=Math.max(0,Math.min(times.length-1,point[0]));return {time:indexTime(times,index),price:point[1],index};
  }
  const anchor=point=>({time:point.time,price:point.price});
  function start(event){
    if(event.button!==0||event.isPrimary===false)return;
    event.preventDefault();event.stopPropagation();focusChart();
    const point=pointAt(event);if(!point)return;
    const target=event.target.closest('[data-drawing-id]'),item=target&&items.find(d=>d.id===target.dataset.drawingId);
    if(tool==='select'&&!item)return;
    if(item)select(item.id);
    if(item?.locked)return;
    gesture.current={id:event.pointerId,start:point,x:event.clientX,y:event.clientY,item,handle:event.target.dataset.handle,moved:false};
    try{svg.current.setPointerCapture(event.pointerId);}catch{cancel();}
  }
  function move(event){
    if(!event.isPrimary)return;
    const point=pointAt(event);if(!point)return;
    const g=gesture.current;
    if(!g){if(draft)setDraft({...draft,points:[draft.points[0],anchor(point)]});return;}
    if(g.id!==event.pointerId||!g.item)return;
    if(Math.hypot(event.clientX-g.x,event.clientY-g.y)<3&&!g.moved)return;
    g.moved=true;
    const next=g.handle===undefined
      ?translateDrawings(items,g.item,times,point.index-g.start.index,point.price-g.start.price)
      :items.map(other=>other.id===g.item.id?{...other,points:other.points.map((p,i)=>i===Number(g.handle)?anchor(point):p)}:other);
    g.edited=next;setEditing(next);
  }
  function finish(event){
    const g=gesture.current;if(!g||g.id!==event.pointerId)return;
    gesture.current=null;setEditing(null);if(svg.current.hasPointerCapture(event.pointerId))svg.current.releasePointerCapture(event.pointerId);
    event.preventDefault();event.stopPropagation();
    if(g.item){if(g.edited)onEdit(g.edited);return;}
    const point=pointAt(event);if(!point)return;
    const item={id:crypto.randomUUID(),type:LINE_VARIANTS[tool]?'trend':tool,...(LINE_VARIANTS[tool]?{variant:tool}:{}),color,points:[anchor(point)]};
    if(tool==='text'){onCommit({...item,text:'Note'});return;}
    if(tool==='horizontal'){onCommit(item);return;}
    if(!draft){setDraft({...item,points:[anchor(point),anchor(point)]});return;}
    if(Math.abs(point.time-draft.points[0].time)<1&&Math.abs(point.price-draft.points[0].price)<1e-8)return;
    if(tool==='position'&&point.price===draft.points[0].price)return;
    onCommit({...draft,points:[draft.points[0],anchor(point)]});
  }

  // Keep the selected handles reachable even when annotations overlap.
  const visible=editing||items;
  const drawings=[...visible.filter(item=>item.id!==selected),...visible.filter(item=>item.id===selected)];
  function shape(item,preview=false){
    const pts=item.type==='horizontal'?[[left,instance.convertToPixel({yAxisIndex:0},item.points[0].price)]]:item.points.map(xy);
    if(pts.some(p=>!p||!p.every(Number.isFinite)))return null;
    const [[x,y],end]=pts,active=selected===item.id&&!preview,[x2,y2]=end||[x,y];
    const style={stroke:item.color,strokeWidth:active?2.5:1.7,fill:'none',pointerEvents:'none',strokeDasharray:preview?'5 4':undefined};
    const hit={stroke:'transparent',strokeWidth:18,fill:'none',pointerEvents:tool==='select'?'stroke':'none'};
    return <g key={item.id} data-drawing-id={item.id} data-drawing-type={item.variant||item.type} data-selected={active} className="drawing-shape" style={{cursor:item.locked?'pointer':'move'}}>
      {item.type==='horizontal'?<><line x1={left} x2={right} y1={y} y2={y} {...style}/><line x1={left} x2={right} y1={y} y2={y} {...hit}/><text x={left+8} y={y-7} fill={item.color} className="drawing-level-label" pointerEvents="none">My level · {formatValue(item.points[0].price)}</text></>:
       item.type==='trend'?<LineTools {...{item,x,y,x2,y2,style,hit,formatValue}} project={price=>instance.convertToPixel({yAxisIndex:0},price)}/>:
       item.type==='rectangle'?<rect x={Math.min(x,x2)} y={Math.min(y,y2)} width={Math.max(1,Math.abs(x2-x))} height={Math.max(1,Math.abs(y2-y))} {...style} fill={`${item.color}20`} pointerEvents={tool==='select'?'all':'none'}/>:
       <text x={x} y={y} fill={item.color} className="drawing-note" style={{pointerEvents:tool==='select'?'all':'none'}}>{item.text}</text>}
      {active&&!item.locked&&tool==='select'&&pts.map(([px,py],i)=><g key={i}><circle cx={item.type==='horizontal'?(left+right)/2:px} cy={py} r={5} fill="var(--panel)" stroke={item.color} strokeWidth={2} pointerEvents="none"/><circle data-handle={i} cx={item.type==='horizontal'?(left+right)/2:px} cy={py} r={12} fill="transparent" pointerEvents="all" style={{cursor:'crosshair'}}/></g>)}
    </g>;
  }
  return <svg ref={svg} className="drawing-overlay" width={width} height={height} aria-hidden="true" onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}>
    <defs><clipPath id={clip}><rect x={left} y={top} width={Math.max(0,right-left)} height={Math.max(0,base-top)}/></clipPath></defs>
    <g clipPath={`url(#${clip})`}>{!hidden&&drawings.map(item=>shape(item))}{!hidden&&draft&&shape(draft,true)}</g>
    {tool!=='select'&&!hidden&&<rect className="drawing-surface" x={left} y={top} width={Math.max(0,right-left)} height={Math.max(0,base-top)} fill="transparent" pointerEvents="all" style={{cursor:'crosshair'}}/>}
  </svg>;
}
