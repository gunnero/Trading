const topics=[
  ['Earnings',/\b(earnings|EPS|quarterly results|profit|revenue)\b/i],
  ['Deals',/\b(acquires?|merger|takeover|buyout|acquisition|merges?)\b/i],
  ['Guidance',/\b(guidance|outlook|forecast|warns?)\b/i],
  ['Regulation',/\b(SEC|FTC|lawsuit|antitrust|regulator|regulatory|investigation|FDA)\b/i]
];
export const categories=[...topics.map(([label])=>label),'Economy','Other'];
const replaceWords=new Map([
  ['climbs','rises'],['surges','rises'],['jumps','rises'],['gains','rises'],['soars','rises'],['grows','rises'],
  ['declines','falls'],['dips','falls'],['slides','falls'],['drops','falls'],['slips','falls'],
  ['stock','shares'],['buys','acquires'],['posts','reports'],['announces','reports'],['forecast','outlook']
]);
const generic=new Set('a an and are at as after before by for from its in is of on the to with amid shares reports market today this'.split(' '));
const words=title=>title.toLowerCase().match(/[a-z0-9]+/g)||[];
function signature(title){
  const tokens=words(title).map(k=>replaceWords.get(k)||k).filter(k=>!generic.has(k));
  const numbers=(title.match(/[+\-]?\$?\d+(?:[.,]\d+)*%?/g)||[]).sort().join('/');
  const polarity=tokens.filter(t=>['not','no','rises','falls','loss','profit','beats','misses','denies','cuts','raises'].includes(t)).sort().join('/');
  const first=tokens.find(t=>/^[a-z]/.test(t)&&!['rises','falls','earnings','revenue','outlook'].includes(t));
  return {tokens:new Set(tokens),numbers,polarity,first};
}
function overlap(a,b){
  if(!a.first||!b.tokens.has(a.first)||!a.tokens.has(b.first)||a.numbers!==b.numbers||a.polarity!==b.polarity||a.tokens.size<5||b.tokens.size<5)return false;
  let count=0;
  for(const word of a.tokens)if(b.tokens.has(word))count++;
  return count>=5&&count/Math.max(a.tokens.size,b.tokens.size)>=.8;
}
export function newsGroups(items){
  const groups=[],seen=new Set(),index=[];
  for(const item of items){
    if(item.url&&seen.has(item.url))continue;
    if(item.url)seen.add(item.url);
    const key=item.title.toLowerCase().replace(/[\s“”"’'.,!?]+/g,' ').trim();
    const mark=signature(item.title);
    const found=index.find(r=>Math.abs(Date.parse(r.group.publishedAt)-Date.parse(item.publishedAt))<86400000&&
      ((r.key===key&&key.length>18&&mark.numbers===r.mark.numbers)||overlap(mark,r.mark)));
    if(found){found.group.also.push(item);continue;}
    const topic=topics.find(([,r])=>r.test(item.title))?.[0]||(item.economy?'Economy':'Other');
    const group={...item,also:[],topic};
    groups.push(group);index.push({key,mark,group});
  }
  return groups;
}

export function personalizedNews(groups,signals){
  const rows=groups.map(group=>{
    const headline=[group,...group.also].map(a=>a.title).join(' ');
    const symbols=new Set(headline.match(/(?<!\w)\$?[A-Z][A-Z0-9.]{0,11}\b/g)||[]);
    const text=' '+words(headline).join(' ')+' ';
    const reasons=new Set();
    const matches=new Set();
    for(const {symbol,name,kind} of signals){
      const company=words(name||'').filter(w=>!['inc','ltd','corp','plc','company','corporation','class','common','stock','the'].includes(w)).join(' ');
      if(!symbol||!(symbols.has('$'+symbol)||symbol.length>=3&&symbols.has(symbol)||company.length>=4&&text.includes(' '+company+' ')))continue;
      reasons.add(kind);matches.add(symbol);
    }
    const rank=(reasons.has('Active')?8:0)+(reasons.has('Selected')?4:0)+(reasons.has('Holding')?2:0)+(reasons.has('Watchlist')?1:0);
    return {...group,rank,reasons:[...reasons],matches:[...matches]};
  });
  return rows.sort((a,b)=>b.rank-a.rank||Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
}
export function changeAt(candles=[],publishedAt){
  const time=Date.parse(publishedAt);
  const i=candles.findIndex(bar=>bar.end*1000>time);
  if(i<1)return null;
  const [a,b]=[candles[i-1],candles[i]];
  if(![a,b].every(c=>c.complete&&!c.partial&&c.ohlc?.[1]>0)||(b.end-a.end)*1000>4*86400000)return null;
  return {before:a.sessionDate,after:b.sessionDate,percent:100*(b.ohlc[1]/a.ohlc[1]-1)};
}
