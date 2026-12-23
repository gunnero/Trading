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
  for(const id of Object.keys(chartActions)){
    const key=data?.[id];
    if(chartKeys.includes(key)&&!Object.values(keys).includes(key))keys[id]=key;
  }
  return keys;
}
export function chartCommand(event,data){
  if(event.isComposing||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||event.defaultPrevented)return null;
  const action=Object.entries(chartBindings(data)).find(([,key])=>key===event.key.toUpperCase());
  if(!action)return null;
  const [,key,shiftKey=false]=chartActions[action[0]];
  return {key,shiftKey,preventDefault:()=>event.preventDefault()};
}
