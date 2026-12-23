// Keep the saved rule grammar in one place. A free-text suggestion is never
// used by the scanner or conflict report until it becomes a saved Check line.
const valid={
  frame:/^(2m|5m|15m|30m|1h|4h|d)$/,direction:/^(bullish|bearish)$/,
  stage:/^(confirmed|retesting|invalidated|expired|waiting-break|waiting-retest|indicator-conflict|extended)$/,
  ema:/^aligned$/,vwap:/^aligned$/,closes:/^[1-5]$/,window:/^(?:[1-9]|[1-5]\d|60)$/,
  fresh:/^(?:[1-9]|1\d|20)$/,widths:/^\d(?:\.\d{1,2})?$/,
  spread:/^\d{1,2}(?:\.\d{1,2})?%$/,iv:/^\d{1,4}(?:\.\d{1,2})?%$/,
  delta:/^-?(?:0(?:\.\d{1,5})?|1(?:\.0+)?)$/,volume:/^\d{1,12}$/,oi:/^\d{1,12}$/,
  'volume/oi':/^\d{1,8}(?:\.\d{1,4})?$/,
};

export function parseCheck(line){
  const pattern=line.trim().toLowerCase().replace(/^check\s+/,'').replace('≤','<=').replace('≥','>=');
  const [,slot,field,op,target]=/^(?:([a-d])\s+)?([a-z/]+)\s*(=|<=|>=)\s*(.+)$/.exec(pattern)||[];
  const contractField=['spread','iv','volume','oi','volume/oi','delta'].includes(field);
  const configured=['closes','window','fresh','widths'].includes(field);
  if(!Object.hasOwn(valid,field)||!valid[field].test(target)||(slot&&!contractField)||(!configured&&!contractField&&op!=='='))return null;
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
  hit=/^(?:require |wait for )?(?:at least |minimum (?:of )?)?([1-5]) confirmation closes?$/.exec(text);
  if(hit)return 'closes '+(/at least|minimum/.test(text)?'>=':'=')+' '+hit[1];
  hit=/^(?:require )?(?:(?:contract )?([a-d]) )?(spread|implied volatility|iv|delta|volume|open interest|oi|volume\/oi)(?: must be| is)? (at least|at most|no more than|no less than|>=|<=|≤|≥|=)\s*(-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)\s*(%|percent)?$/.exec(text);
  if(hit){
    const [,slot,name,term,value,suffix]=hit;
    const field=name.replace('implied volatility','iv').replace('open interest','oi');
    const operator=({ 'at least':'>=', 'at most':'<=','no more than':'<=','no less than':'>=' })[term]||term;
    return [slot,field,operator,value.replaceAll(',','')+(suffix?'%':'')].filter(Boolean).join(' ');
  }
  return null;
}

export function reviewRules(rules){
  const lines=rules.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const checks=lines.filter(line=>/^check\s+/i.test(line));
  const existing=new Set(checks.map(line=>parseCheck(line)?.key).filter(Boolean));
  const proposals=[],manual=[];
  for(const line of lines){
    if(/^check\s+/i.test(line)){
      if(!parseCheck(line))manual.push(line);
      continue;
    }
    const proposed=propose(line);
    const parsed=proposed&&parseCheck(proposed);
    if(!parsed){manual.push(line);continue;}
    if(!existing.has(parsed.key)){
      proposals.push({line,check:'Check '+parsed.key});
      existing.add(parsed.key);
    }
  }
  return {proposals,manual,count:checks.length};
}
