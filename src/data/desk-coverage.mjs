// A verified occurrence cannot vouch for another identical number in prose.
// Prior saved answers have no offsets, so do not infer matches from their text.
export function figureCoverage(answer){
  const text=answer?.text||'';
  const matched=(answer?.figureChecks||[]).filter(check=>check.passed&&Number.isInteger(check.start)&&
    Number.isInteger(check.end)&&check.start>=0&&check.start<check.end&&check.end<=text.length);
  const unverified=[];
  const verified=new Set(matched.map(({start,end})=>start+'-'+end));
  for(const hit of text.matchAll(/(?:[−+-]\$|[−+-]?)(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)/g)){
    const end=hit.index+hit[0].length;
    if(!verified.has(hit.index+'-'+end)){
      unverified.push({start:hit.index,end,value:hit[0],context:text.slice(Math.max(0,hit.index-22),end+22)});
    }
  }
  return {matched,unverified};
}
