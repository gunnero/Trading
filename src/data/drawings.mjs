export const LINE_VARIANTS={fib:'Fibonacci retracement',channel:'Channel',arrow:'Arrow',measure:'Measure',position:'Position plan'};
export const LINE_FACTORS={channel:[-1,-.5,-.25,-.1,.1,.25,.5,1],position:[1,1.5,2,3,4]};
export const DRAWING_TYPES=['horizontal','trend','rectangle','text'];
export const DRAWING_PALETTE={'#efbd4e':'Amber','#27cbb0':'Green','#f46f73':'Red','#73b8ff':'Blue','#e8edf0':'White','#713bdd':'Violet'};
export const DRAWING_COLORS=Object.keys(DRAWING_PALETTE);
export const MAX_DRAWINGS=80;
export function validateDrawings(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>300)throw new Error('Invalid chart drawings.');
  let total=0;const result={};
  for(const [key,items] of Object.entries(value)){
    if(!/^(?:QQQ|SPY|NQ|ES|VIX|VIX1D|DXY|US10Y|US2Y|NYMEX:CL1!|COMEX:GC1!|CME_MINI:RTY1!|(?:NASDAQ|NYSE|AMEX|CBOE|NYSEARCA|NYSEAMERICAN|BATS):[A-Z][A-Z0-9.]{0,9})\|(2m|5m|15m|30m|1h|4h|D|W|M)$/.test(key)||!Array.isArray(items)||items.length>MAX_DRAWINGS||(total+=items.length)>1000)throw new Error('Invalid chart drawing scope or limit.');
    const ids=new Set();result[key]=items.map(item=>{
      if(!item||typeof item.id!=='string'||!item.id||item.id.length>80||ids.has(item.id)||!DRAWING_TYPES.includes(item.type)||!DRAWING_COLORS.includes(item.color)||!Array.isArray(item.points)||item.points.length!==(['trend','rectangle'].includes(item.type)?2:1))throw new Error('Invalid chart drawing.');
      ids.add(item.id);
      const points=item.points.map(p=>{
        if(!p||typeof p.time!=='number'||!Number.isFinite(p.time)||p.time<0||p.time>7258118400||typeof p.price!=='number'||!Number.isFinite(p.price)||Math.abs(p.price)>1e9)throw new Error('Invalid drawing coordinates.');
        return {time:p.time,price:p.price};
      });
      if(item.type==='text'&&(typeof item.text!=='string'||!item.text.trim()||item.text.length>120))throw new Error('Drawing notes need 1–120 characters.');
      const extra={};
      if(item.locked!==undefined){
        if(typeof item.locked!=='boolean')throw Error('Invalid drawing lock.');
        if(item.locked)extra.locked=true;
      }
      if(item.group!==undefined){
        if(!Number.isInteger(item.group)||item.group<1||item.group>MAX_DRAWINGS)throw Error('Invalid drawing group.');
        extra.group=item.group;
      }
      if(item.variant!==undefined){
        if(item.type!=='trend'||typeof item.variant!=='string'||!Object.hasOwn(LINE_VARIANTS,item.variant))throw Error('Invalid line tool.');
        extra.variant=item.variant;
      }
      if(item.factor!==undefined){
        if(!LINE_FACTORS[item.variant]?.includes(item.factor))throw Error('Invalid line spacing or ratio.');
        extra.factor=item.factor;
      }
      return {id:item.id,type:item.type,color:item.color,points,...extra,...(item.type==='text'?{text:item.text}:{})};
    });
  }
  return result;
}

// Anchors keep their source times when a rolling history gains or loses candles.
export function timeIndex(times,time){
  if(!times.length||time<times[0]||time>times.at(-1))return null;
  let lo=0,hi=times.length-1;
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(times[mid]<time)lo=mid+1;else hi=mid;}
  return times[lo]===time||lo===0?lo:lo-1+(time-times[lo-1])/(times[lo]-times[lo-1]);
}
export function indexTime(times,index){
  const bounded=Math.max(0,Math.min(times.length-1,index)),lo=Math.floor(bounded),hi=Math.ceil(bounded);
  return times[lo]+(times[hi]-times[lo])*(bounded-lo);
}

export function translateDrawings(items,item,times,shift,rise){
  const members=items.filter(other=>other.id===item.id||(item.group&&item.group===other.group));
  if(members.some(other=>other.locked))return items;
  const indices=members.flatMap(other=>other.type==='horizontal'?[]:other.points.map(p=>timeIndex(times,p.time)));
  const delta=indices.includes(null)||!indices.length?0:Math.max(-Math.min(...indices),Math.min(times.length-1-Math.max(...indices),shift));
  return items.map(other=>members.includes(other)?{...other,points:other.points.map(p=>({
    time:other.type==='horizontal'||!delta?p.time:indexTime(times,timeIndex(times,p.time)+delta),
    price:p.price+rise,
  }))}:other);
}

export function canCopyDrawing(all,scope){
  const count=all[scope]?.length||0;
  return count<MAX_DRAWINGS&&(count>0||Object.keys(all).length<300)&&Object.values(all).reduce((n,list)=>n+list.length,0)<1000;
}
