import {quoteState,spread} from './option-chain.mjs';

export const windows=[1,5,15];
export function premiumMoves(history,rows,clock,now){
  const result=new Map();
  for(const [key,list] of history){
    if(list.at(-1).at<now-910000||list.at(-1).at>now)history.delete(key);
  }
  for(const row of rows){
    if(quoteState(row,clock,now)!=='Live')continue;
    const mid=spread(row).mid;
    const list=history.get(row.key)||[];
    while(list.length&&list[0].at<now-910000)list.shift();
    if(!list.length||now-list.at(-1).at>=1000)list.push({at:now,mid});
    history.set(row.key,list);
    result.set(row.key,windows.map(minutes=>{
      const target=now-minutes*60000;
      const base=list.findLast(p=>p.at<=target);
      if(!base||target-base.at>5000)return null;
      return 100*(mid/base.mid-1);
    }));
  }
  while(history.size>128)history.delete(history.keys().next().value);
  return result;
}
