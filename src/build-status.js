const listeners=new Set();
let update=null;
export const currentBuild=typeof document==='undefined'?null:
  document.querySelector('script[type="module"][src^="/assets/index-"]')?.getAttribute('src');
export function observeBuild(response){
  if(!currentBuild||!response.ok)return;
  const value=response.headers.get('X-Desk-Build');
  if(!/^\/assets\/index-[\w-]+\.js$/.test(value))return;
  const next=value===currentBuild?null:value;
  if(next===update)return;
  update=next;
  for(const listener of listeners)listener();
}
export function subscribeBuild(listener){
  listeners.add(listener);
  return ()=>listeners.delete(listener);
}
export const availableBuild=()=>update;
