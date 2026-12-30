import {withFlowDestination} from './navigation.mjs';
import {validateDisplayTime} from './display-time.mjs';
import {choices} from './theme-colors.mjs';

export const profiles=['Trading','Research','Portfolio'];
const widths=['full','half'];
const sizes={markets:widths,move:widths,setup:widths,briefing:widths,chart:['short','standard','tall'],watch:['3','5','10']};
const assert=value=>{if(!value)throw Error('Invalid display profile.');};
function fields(value,keys){
  assert(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key)));
}
function ids(values,allowed,complete=false){
  assert(Array.isArray(values)&&(!complete||values.length===allowed.length)&&
    values.every(id=>allowed.includes(id))&&new Set(values).size===values.length);
  return [...values];
}
function layoutProfile({menu,density,layout},destinations){
  fields(menu,['order','pinned']);
  const order=ids(withFlowDestination(menu.order,destinations),destinations,true),pinned=ids(menu.pinned,destinations);
  assert(['comfortable','compact','extra'].includes(density));
  assert(Array.isArray(layout)&&layout.some(row=>row?.visible===true));
  ids(layout.map(row=>row.id),Object.keys(sizes),true);
  const rows=layout.map(row=>{
    fields(row,['id','size','visible']);
    const {id,size,visible}=row;
    assert(sizes[id].includes(size)&&typeof visible==='boolean');
    return {id,size,visible};
  });
  return {menu:{order,pinned},density,layout:rows};
}

// All fields are names from finite UI choices except the validated IANA zone.
// Apply the same schema in both directions, including previously saved layouts.
export function displayProfile(data,destinations){
  const layoutKeys=['menu','density','layout'];
  const legacy=data?.format===1;
  const extended=['theme','colors','shortcuts','profiles','displayTime'];
  fields(data,['format',...layoutKeys,...(legacy?[]:extended)]);
  const base=layoutProfile(data,destinations);
  if(legacy)return {format:1,...base};
  assert(data.format===2&&['light','dark'].includes(data.theme));
  const colors={};
  fields(data.colors,Object.keys(choices));
  for(const [key,[,options]] of Object.entries(choices)){
    const shade=data.colors[key];
    assert(typeof shade==='string'&&(shade===''||Object.hasOwn(options,shade)));
    colors[key]=shade;
  }
  fields(data.shortcuts,[...destinations,'settings/workspace','commands']);
  const used=new Set();
  for(const code of Object.values(data.shortcuts)){
    assert(typeof code==='string'&&/^[K0-9]$/.test(code)&&!used.has(code));
    used.add(code);
  }
  fields(data.profiles,profiles);
  const saved={};
  for(const [name,profile] of Object.entries(data.profiles)){
    fields(profile,layoutKeys);
    saved[name]=layoutProfile(profile,destinations);
  }
  const result={format:2,...base,theme:data.theme,colors,shortcuts:{...data.shortcuts},profiles:saved};
  if(Object.hasOwn(data,'displayTime')){
    fields(data.displayTime,['timeZone','hourCycle']);
    result.displayTime=validateDisplayTime(data.displayTime);
  }
  return result;
}
