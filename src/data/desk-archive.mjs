// Flat, regular files only. The same POSIX tar writer adds browser preferences
// locally so they do not have to travel to the server.
const encoder=new TextEncoder();
export function tarFile(name,bytes){
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,98}$/.test(name)||!(bytes instanceof Uint8Array)||bytes.length>0xffffffff)throw Error('Invalid export file');
  const header=new Uint8Array(512);
  const field=(start,text)=>header.set(encoder.encode(text),start);
  const octal=(start,width,n)=>field(start,n.toString(8).padStart(width-1,'0')+'\0');
  field(0,name);octal(100,8,0o600);octal(108,8,0);octal(116,8,0);
  octal(124,12,bytes.length);octal(136,12,Math.floor(Date.now()/1000));
  field(148,'        0');field(257,'ustar\0'+'00');
  octal(148,7,header.reduce((a,b)=>a+b,0));
  return [header,bytes,new Uint8Array((512-bytes.length%512)%512)];
}
export function tarJSON(name,value){
  return tarFile(name+'.json',encoder.encode(JSON.stringify(value)));
}
const preference=/^trading-desk\.(?:appearance|(?:colors|compact|chain|chain-columns|chain-keys|contract-alerts|disconnect-sound|level-alerts|market-pins|market-reminders|navigation|options-layout|overview-layout|pair-gap|pins|rail-collapsed|risk-limits|shortcuts|split|volume-alerts)\.v1|layout-profile\.v1\.(?:Trading|Research|Portfolio)|(?:contract-filters|overlays)\.v1\.[A-Za-z0-9:._!|-]{1,100})$/;
export function browserPreferences(storage){
  const values={};
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(preference.test(key))values[key]=storage.getItem(key);
  }
  return values;
}
