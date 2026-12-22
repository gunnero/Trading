const topics=[
  ['Earnings',/\b(earnings|EPS|quarterly results|profit|revenue)\b/i],
  ['Deals',/\b(acquires?|merger|takeover|buyout|acquisition|merges?)\b/i],
  ['Guidance',/\b(guidance|outlook|forecast|warns?)\b/i],
  ['Regulation',/\b(SEC|FTC|lawsuit|antitrust|regulator|regulatory|investigation|FDA)\b/i]
];
export const categories=[...topics.map(([label])=>label),'Economy','Other'];
export function newsGroups(items){
  const groups=[],latest=new Map();
  for(const item of items){
    const key=item.title.toLowerCase().replace(/[\s“”"’'.,!?]+/g,' ').trim();
    const previous=latest.get(key);
    if(previous&&key.length>18&&Math.abs(Date.parse(previous.publishedAt)-Date.parse(item.publishedAt))<86400000){
      previous.also.push(item);continue;
    }
    const topic=topics.find(([,r])=>r.test(item.title))?.[0]||(item.economy?'Economy':'Other');
    const group={...item,also:[],topic};
    groups.push(group);latest.set(key,group);
  }
  return groups;
}
export function changeAt(candles=[],publishedAt){
  const time=Date.parse(publishedAt);
  const i=candles.findIndex(bar=>bar.end*1000>time);
  if(i<1)return null;
  const [a,b]=[candles[i-1],candles[i]];
  if(![a,b].every(c=>c.complete&&!c.partial&&c.ohlc?.[1]>0)||(b.end-a.end)*1000>4*86400000)return null;
  return {before:a.sessionDate,after:b.sessionDate,percent:100*(b.ohlc[1]/a.ohlc[1]-1)};
}
