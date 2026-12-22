export const defaultRules=Object.freeze({confirm:1,window:12,fresh:3,widths:1,floorPct:0.1,ema:true,vwap:true});
export const fields=[
  ['confirm','Closes to confirm, including retest',1,5,1],
  ['window','Candles after break to confirm',1,60,1],
  ['fresh','Confirmed for this many bars',1,20,1],
  ['widths','Maximum distance in zone widths',.25,5,.25],
  ['floorPct','Minimum zone width (% of price)',.01,2,.01]
];
export function checkedRules(input){
  const rules={};
  for(const [key,label,min,max,step] of fields){
    const n=input?.[key];
    if(!Number.isFinite(n)||n<min||n>max||Math.abs(n/step-Math.round(n/step))>1e-8)throw Error('Check '+label);
    rules[key]=n;
  }
  if(rules.confirm>rules.window)throw Error('Confirmation must fit in the retest window.');
  if(typeof input.ema!=='boolean'||typeof input.vwap!=='boolean')throw Error('Check indicator requirements.');
  return {...rules,ema:input.ema,vwap:input.vwap};
}
export function versionAt(versions,instant){
  const at=Date.parse(instant);
  return versions.findLast(version=>Date.parse(version.at)<=at);
}

export const ruleDefaults=Object.freeze({id:0,at:null,rules:defaultRules});
export function ruleLabel(version=ruleDefaults){
  const {id,rules:r}=version;
  const indicators=[r.ema&&'EMA 9/21',r.vwap&&'VWAP'].filter(Boolean);
  return [id?'Rules v'+id:'Desk defaults',r.confirm+' confirmation '+(r.confirm===1?'close':'closes'),
    r.window+' bar window',r.fresh+' bars fresh',r.widths+' widths',r.floorPct+'% floor',indicators.join(' + ')||'No indicator filter'].join(' · ');
}
