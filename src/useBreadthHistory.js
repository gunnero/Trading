import {useEffect,useMemo,useState} from 'react';
import {watchBreadth} from './data/watch-breadth.mjs';
import {appendBreadth} from './data/market-dashboard.mjs';

const key='desk.watch-participation';
function saved(){
  try{
    const data=JSON.parse(sessionStorage.getItem(key));
    if(Array.isArray(data))return data.filter(r=>r&&Number.isFinite(r.last)&&
      [r.up,r.down,r.flat,r.total,r.used].every(n=>Number.isSafeInteger(n)&&n>=0)&&
      r.up+r.down+r.flat===r.used&&r.used<=r.total).slice(-420);
  }catch{/* Unavailable tab storage. */}
  return [];
}

// Only consume the full watchlist responses already requested by these pages.
export function useBreadthHistory(watchlist,quotes,active){
  const [samples,save]=useState(saved);
  const point=useMemo(()=>active?watchBreadth(watchlist,quotes,{byKey:{}},Date.now()):null,[watchlist,quotes,active]);
  useEffect(()=>{
    if(!point?.used||document.hidden)return;
    const {day,last,up,down,flat,total,used}=point;
    save(old=>{
      const prev=old.at(-1);
      if(prev&&(prev.last>last||prev.last===last&&prev.up===up&&prev.down===down&&prev.flat===flat&&prev.total===total))return old;
      return appendBreadth(old,{day,last,up,down,flat,total,used});
    });
  },[point]);
  useEffect(()=>{
    if(samples.length)try{sessionStorage.setItem(key,JSON.stringify(samples));}catch{/* Keep in memory. */}
  },[samples]);
  return samples;
}
