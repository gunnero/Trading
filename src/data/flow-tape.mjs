import {compare,pairs} from './flow-review.mjs';

export function divergence(delta){
  if(!Number.isFinite(delta?.move)||!delta.move)return null;
  const falling=delta.move<0;
  const against=r=>falling?r.calls>r.puts:r.puts>r.calls;
  const added=against(delta),session=against(delta.after);
  return added||session?{added,session,falling}:null;
}

// Anchor buckets to the first sample so later polls preserve selections. Use actual
// boundaries, never divide a partial observation by an assumed minute.
export function timeline(frames){
  const result=[];
  let next=frames[0]?.at+60000;
  for(let i=1;i<frames.length;i++){
    if(frames[i].at<next)continue;
    const change=compare(frames,i,1);
    if(!change)continue;
    result.push(change);
    next=change.at+60000;
  }
  return result;
}

const sides=['ask','bid','unknown'];
const valid=n=>Number.isSafeInteger(n)&&n>=0;
function accepted(t,at){
  return t&&valid(t.start)&&t.start>=at-60000&&t.start<=at&&valid(t.prints)&&t.prints>0&&
    valid(t.last)&&t.last>=t.start&&t.last<=at&&sides.every(k=>Array.isArray(t[k])&&
      t[k].length===2&&t[k].every(valid)&&!!t[k][0]===!!t[k][1])&&
    sides.reduce((sum,k)=>sum+t[k][0],0)>=t.prints;
}
export function tapeTotals(frame){
  // Compare only the same strikes on both sides. Empty samples can be
  // caused by missing permissions or inactivity, so never impute a zero.
  const list=pairs(frame.rows.map(r=>({...r,sampled:accepted(r.leg?.tape,frame.at)?1:null})),'sampled');
  if(!list.length)return null;
  const result={count:list.length,prints:0,last:0,start:frame.at,shortest:0,clipped:false};
  for(const right of ['C','P']){
    const row=result[right]={ask:[0,0],bid:[0,0],unknown:[0,0],total:[0,0]};
    for(const pair of list){
      const t=pair[right].leg.tape;
      result.prints+=t.prints;
      result.last=Math.max(result.last,t.last);
      result.start=Math.min(result.start,t.start);
      result.shortest=Math.max(result.shortest,t.start);
      result.clipped ||= t.clipped;
      for(const k of sides)for(let j=0;j<2;j++){
        row[k][j]+=t[k][j];
        row.total[j]+=t[k][j];
        if(!valid(row.total[j]))return null;
      }
    }
  }
  return result;
}
