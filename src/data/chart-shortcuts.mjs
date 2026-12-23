import {LINE_VARIANTS} from './drawings.mjs';
export const drawingActions={
  select:'Select or cancel',horizontal:'Horizontal level',trend:'Trend line',rectangle:'Rectangle',text:'Text note',
  ...LINE_VARIANTS,undo:'Undo drawing',redo:'Redo drawing',remove:'Delete selection',copy:'Duplicate selection',lock:'Lock or unlock selection',visible:'Show or hide drawings'
};
const focusedLetter=e=>!e.isComposing&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.defaultPrevented;
export function drawingCommand(event,data){
  if(!focusedLetter(event)||event.repeat)return;
  const bindings=chartBindings(data);
  return Object.keys(drawingActions).find(id=>bindings[id]===event.key.toUpperCase());
}

export const chainKeyStorage='desk.shortcuts.options.v1';
export const chainActions={qqq:['Switch to QQQ','Q'],spy:['Switch to SPY','S'],atm:['Nearest ATM strike','A'],lower:['Lower strike','['],higher:['Higher strike',']']};
export const chainKeys='ABCDEFGHIJKLMNOPQRSTUVWXYZ[]'.split('');
export function chainBindings(data){
  const result={};
  for(const [id,[,fallback]] of Object.entries(chainActions)){
    const value=data?.[id]??fallback;
    const key=chainKeys.includes(value)?value:value===''?'':fallback;
    result[id]=Object.values(result).includes(key)?'':key;
  }
  return result;
}
export function chainCommand(event,bindings){
  if(!focusedLetter(event))return;
  const key=event.key.toUpperCase();
  if(!key)return;
  return Object.keys(chainActions).find(id=>bindings[id]===key);
}

// Extra chart-local bindings. Keep the standard controls available and do
// not intercept browser, input, or drawing shortcuts.
export const chartActions={
  zoomIn:['Zoom time in','+'],zoomOut:['Zoom time out','-'],earlier:['Pan earlier','ArrowLeft'],later:['Pan later','ArrowRight'],
  scaleIn:['Expand price','+',true],scaleOut:['Compress price','-',true],up:['Pan up','ArrowUp'],down:['Pan down','ArrowDown'],
  auto:['Auto price','a'],reset:['Reset view','Home'],
};
export const chartKeys='BCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
export const chartKeyStorage='desk.shortcuts.chart.v1';
export function chartBindings(data){
  const keys={};
  for(const id of [...Object.keys(chartActions),...Object.keys(drawingActions)]){
    const key=data?.[id];
    if(chartKeys.includes(key)&&!Object.values(keys).includes(key))keys[id]=key;
  }
  return keys;
}
export function chartCommand(event,data){
  if(event.isComposing||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||event.defaultPrevented)return null;
  const action=Object.entries(chartBindings(data)).find(([,key])=>key===event.key.toUpperCase());
  if(!action||!Object.hasOwn(chartActions,action[0]))return null;
  const [,key,shiftKey=false]=chartActions[action[0]];
  return {key,shiftKey,preventDefault:()=>event.preventDefault()};
}
