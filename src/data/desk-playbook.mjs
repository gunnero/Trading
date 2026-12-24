// Keep the saved rule grammar in one place. A free-text suggestion is never
// used by the scanner or conflict report until it becomes a saved Check line.
const valid={
  frame:/^(2m|5m|15m|30m|1h|4h|d)$/,direction:/^(bullish|bearish)$/,
  stage:/^(confirmed|retesting|invalidated|expired|waiting-break|waiting-retest|indicator-conflict|extended)$/,
  ema:/^aligned$/,vwap:/^aligned$/,closes:/^[1-5]$/,window:/^(?:[1-9]|[1-5]\d|60)$/,
  fresh:/^(?:[1-9]|1\d|20)$/,widths:/^\d(?:\.\d{1,2})?$/,
  spread:/^\d{1,2}(?:\.\d{1,2})?%$/,iv:/^\d{1,4}(?:\.\d{1,2})?%$/,
  delta:/^-?(?:0(?:\.\d{1,5})?|1(?:\.0+)?)$/,volume:/^\d{1,12}$/,oi:/^\d{1,12}$/,
  side:/^(call|put)$/,age:/^\d{1,3}$/,distance:/^\d{1,3}(?:\.\d{1,4})?$/,
  'volume/oi':/^\d{1,8}(?:\.\d{1,4})?$/,
};

export function parseCheck(line){
  const pattern=line.trim().toLowerCase().replace(/^check\s+/,'').replace('≤','<=').replace('≥','>=');
  const [,slot,field,op,target]=/^(?:([a-d])\s+)?([a-z/]+)\s*(=|<=|>=|<|>)\s*(.+)$/.exec(pattern)||[];
  const contractField=['spread','iv','volume','oi','volume/oi','delta','side'].includes(field);
  const configured=['closes','window','fresh','widths'].includes(field);
  const numeric=configured||(contractField&&field!=='side')||['age','distance'].includes(field);
  if(!Object.hasOwn(valid,field)||!valid[field].test(target)||(slot&&!contractField)||(!numeric&&op!=='='))return null;
  const key=[slot,field,op,target].filter(Boolean).join(' ');
  return {slot,field,op,target,contractField,configured,key};
}

function propose(line){
  const text=line.toLowerCase().replace(/^[-•*]\s*/,'').replace(/[.!]$/,'').trim();
  let hit=/^(?:use |require )?(?:a )?(2|5|15|30)[ -]?(?:m|min|minutes?)(?: chart| timeframe| candles)?$/.exec(text);
  if(hit)return 'frame = '+hit[1]+'m';
  hit=/^(?:(?:use |require )?(?:a )?)(1|4)[ -]?(?:h|hours?)(?: chart| timeframe| candles)?$/.exec(text);
  if(hit)return 'frame = '+hit[1]+'h';
  hit=/^(?:only (?:take |trade )?|require )?(bullish|bearish) setups?(?: only)?$/.exec(text);
  if(hit)return 'direction = '+hit[1];
  if(/^(?:wait for |require )(?:a )?confirmed retest$/.test(text))return 'stage = confirmed';
  hit=/^(?:require )?(ema(?: 9\/21)?|vwap)(?: must (?:align|be aligned)| aligned| alignment)$/.exec(text);
  if(hit)return hit[1].split(' ')[0]+' = aligned';
  hit=/^(calls?|puts?) only$|^only (?:trade |take )?(calls?|puts?)$/.exec(text);
  if(hit)return 'side = '+(hit[1]||hit[2]).replace(/s$/,'');
  hit=/^at most (\d{1,3}) (?:bars|candles) since confirmation$/.exec(text);
  if(hit)return 'age <= '+hit[1];
  hit=/^within (\d+(?:\.\d+)?) zone widths? of (?:the )?break(?:out)? edge$/.exec(text);
  if(hit)return 'distance <= '+hit[1];
  hit=/^(?:require |wait for )?(?:at least |minimum (?:of )?)?([1-5]) confirmation closes?$/.exec(text);
  if(hit)return 'closes '+(/at least|minimum/.test(text)?'>=':'=')+' '+hit[1];
  hit=/^(?:require )?(?:(?:contract )?([a-d]) )?(spread|implied volatility|iv|delta|volume|open interest|oi|volume\/oi)(?: must be| is)? (at least|at most|no more than|no less than|less than|greater than|below|above|>=|<=|≤|≥|=|<|>)\s*(-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)\s*(%|percent)?$/.exec(text);
  if(hit){
    const [,slot,name,term,value,suffix]=hit;
    const field=name.replace('implied volatility','iv').replace('open interest','oi');
    const operator=({ 'at least':'>=', 'at most':'<=','no more than':'<=','no less than':'>=','less than':'<','greater than':'>',below:'<',above:'>' })[term]||term;
    return [slot,field,operator,value.replaceAll(',','')+(suffix?'%':'')].filter(Boolean).join(' ');
  }
  return null;
}

export function satisfies(observed,{op,target}){
  if(typeof observed==='string')return op==='='&&observed===target;
  if(!Number.isFinite(observed))return false;
  const diff=observed-parseFloat(target);
  const epsilon=1e-9;
  return op==='='?Math.abs(diff)<epsilon:op==='>='?diff>=-epsilon:op==='<='?diff<=epsilon:
    op==='>'?diff>epsilon:diff< -epsilon;
}

// Compare only explicit constraints on the same measure and contract slot.
// Contradictory instructions remain visible even with no eligible market reading.
function incompatible(a,b){
  if(a.field!==b.field||a.slot!==b.slot)return false;
  const value=rule=>rule.field==='frame'||!Number.isFinite(parseFloat(rule.target))?rule.target:parseFloat(rule.target);
  if(a.op==='=')return !satisfies(value(a),b);
  if(b.op==='=')return !satisfies(value(b),a);
  if(a.op[0]===b.op[0])return false;
  const [low,high]=a.op[0]==='>'?[a,b]:[b,a];
  const discrete=['closes','window','fresh','age','volume','oi'].includes(a.field);
  if(discrete)return value(low)+(low.op==='>'?1:0)>value(high)-(high.op==='<'?1:0);
  return value(low)>value(high)||value(low)===value(high)&&(low.op==='>'||high.op==='<');
}

export function reviewRules(rules){
  const lines=rules.split(/\r?\n/).map((line,i)=>({line:line.trim(),number:i+1})).filter(x=>x.line);
  const explicit=lines.filter(({line})=>/^check\s+/i.test(line));
  const checks=explicit.slice(0,20).map(({line,number})=>({line,number,rule:parseCheck(line)}));
  const existing=new Set(checks.map(x=>x.rule?.key).filter(Boolean));
  const proposals=[],manual=[],issues=[],skipped=[];
  for(const entry of checks){
    if(!entry.rule){manual.push(entry.line);continue;}
    const opposing=checks.find(other=>other.number<entry.number&&other.rule&&incompatible(entry.rule,other.rule));
    if(opposing)issues.push('Lines '+opposing.number+' and '+entry.number+' cannot both pass ('+opposing.rule.key+' and '+entry.rule.key+').');
  }
  for(const {line,number} of lines){
    if(/^check\s+/i.test(line)){
      if(number>checks.at(-1).number)skipped.push({number,line,reason:'Beyond 20 checks'});
      continue;
    }
    const proposed=propose(line);
    const parsed=proposed&&parseCheck(proposed);
    if(!parsed)manual.push(line);
    if(!parsed||!existing.has(parsed.key)){
      skipped.push({number,line,reason:parsed?'Approval needed':'Manual review'});
      if(parsed&&!proposals.some(p=>p.check==='Check '+parsed.key))proposals.push({line,check:'Check '+parsed.key});
    }
  }
  return {proposals,manual,checks,issues,skipped,count:explicit.length,lines:lines.length};
}
