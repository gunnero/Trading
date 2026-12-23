import {parseCheck} from '../src/data/desk-playbook.mjs';
import {contractReading} from '../src/data/desk-contract.mjs';

// Retain the newest exchanges and recover earlier, on-topic exchanges within
// the same bound. Never send a private or source-only turn to the model.
export function sharedHistory(previous,question,focus,limit=10){
  const shared=previous.filter(turn=>turn.shared&&!turn.data.localOnly);
  const tokens=text=>text.toLowerCase().match(/[a-z0-9.]{4,}/g)||[];
  const terms=new Set(tokens(question));
  const recent=limit===2?1:6;
  const matches=shared.slice(0,-recent).map((turn,index)=>{
    const old=turn.data.focus;
    const symbols=old?.symbols?.filter(s=>focus?.symbols?.includes(s))||[];
    const overlap=[...new Set(tokens(turn.question))].filter(word=>terms.has(word)).length;
    const score=overlap+symbols.length*3+(old?.topic===focus?.topic&&old?.topic!=='general'?1:0);
    return {index,score};
  }).filter(item=>item.score>0).sort((a,b)=>b.score-a.score||b.index-a.index).slice(0,limit-recent);
  const keep=new Set(matches.map(m=>m.index));
  const selected=shared.filter((_,i)=>keep.has(i)||i>=shared.length-recent);
  return (selected.length===limit?selected:[...shared.filter(t=>!selected.includes(t)).slice(selected.length-limit),...selected]
    .sort((a,b)=>shared.indexOf(a)-shared.indexOf(b))).map(turn=>({
      question:turn.question,answer:turn.data.answer?.text?.slice(0,900),asOf:turn.data.generatedAt,
    }));
}

export function priorFocus(turns,question){
  let focus=turns.at(-1)?.data.focus;
  const referring=/\b(it|those|them|that (?:chart|one|setup)|the same|same chart|first|second|third|fourth|former|latter)\b/i.test(question);
  if(!referring||focus?.localOnly)return focus;
  if(!focus?.symbols?.length){
    for(const turn of turns.slice().reverse()){
      if(turn.data.localOnly)break;
      if(turn.data.focus?.symbols?.length){focus=turn.data.focus;break;}
    }
  }
  if(!(focus?.symbols?.length>1))return focus;
  const word=/\b(first|second|third|fourth|former|latter)(?: one| symbol| ticker| stock| chart)?[?.!]*$/i.exec(question.trim())?.[1]?.toLowerCase();
  if(!word)return focus;
  const ordinal={first:0,second:1,third:2,fourth:3,former:0,latter:1}[word];
  return ordinal<focus.symbols.length&&(!['former','latter'].includes(word)||focus.symbols.length===2)?
    {...focus,symbols:[focus.symbols[ordinal]],resolved:true}:focus;
}

export function historicalPatterns(rows,setup,truncated){
  const source={id:'similar-setups',title:'Similar setups',route:'journal/strategy',source:'Recorded strategy observations',status:'partial',rows:[]};
  if(!setup)return {...source,message:'A single dated break is required. Select a ticker with a current setup and try again.'};
  const {symbol,timeframe,direction,sessionDate,marketKey,checks=[]}=setup;
  const matches=rows.filter(r=>r.day<sessionDate&&r.symbol===symbol&&r.listing===marketKey&&r.frame===timeframe&&r.direction===direction);
  const alignment=r=>checks.filter(c=>typeof c.passed==='boolean'&&r.checks?.some(other=>other.name===c.name&&other.passed===c.passed)).length;
  matches.sort((a,b)=>alignment(b)-alignment(a)||b.confirmedAt-a.confirmedAt);
  const measured=matches.filter(r=>Number.isFinite(r.outcome?.move));
  const mean=measured.length?(measured.reduce((sum,r)=>sum+r.outcome.move,0)/measured.length).toFixed(3)+'% mean directional move':'No measured moves';
  return {...source,status:truncated?'partial':'ok',limited:truncated||matches.length>10,
    message:marketKey+' · '+direction+' · '+timeframe+' · earlier than '+sessionDate+'. '+matches.length+' prior retests, ranked by matching indicator checks then recency. '+mean+' over three bars ('+measured.length+' measured). Rules can differ. Underlying only.'+(truncated?' Latest 1,000 observations.':''),
    rows:matches.slice(0,10).map(r=>({
      title:r.day+' · '+r.symbol+' · '+(r.qualified?'Qualified':'Conflict'),
      detail:new Date(r.confirmedAt*1000).toISOString()+' · '+alignment(r)+'/'+checks.length+' matching checks · '+(r.decision||'No decision')+' · '+
        (Number.isFinite(r.outcome?.move)?r.outcome.move.toFixed(3)+'% over three bars':'Outcome unavailable')+' · '+r.source,
    }))};
}

// Parse only explicit, line-delimited constraints. Prose is never classified as
// a match and enabled scan filters are distinct from observed indicator passes.
export function ruleCheck(lesson,evidence){
  if(!lesson?.rules)return null;
  const rules=lesson.rules.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const checks=rules.filter(line=>/^check\s+/i.test(line));
  if(!checks.length)return null;
  const candidates=evidence.sources.find(s=>s.id==='setups')?.rows||[];
  const setup=candidates.length===1?candidates[0].setup:null;
  const contract=evidence.contractDelta?.reason?null:evidence.trackedContract;
  const rows=checks.slice(0,20).map(line=>{
    const parsed=parseCheck(line);
    if(!parsed)return {title:'Unrecognized',detail:line.slice(0,120)};
    const {slot,field,op,target,contractField,configured,key:pattern}=parsed;
    const item=slot?evidence.trackedComparison?.['abcd'.indexOf(slot)]:contract;
    const facts=contractField&&item&&(!setup||setup.marketKey===(item.listing||item.symbol))?contractFacts(item):null;
    const indicator=setup?.checks?.find(c=>c.name.toLowerCase().includes(field))?.passed;
    const percent=target.endsWith('%');
    const observed=contractField?facts?.[field+(percent?' %':'')]:configured?setup?.rules?.[field==='closes'?'confirm':field]:
      ({frame:setup?.timeframe?.toLowerCase(),stage:setup?.stage,direction:setup?.direction,
      [field==='ema'||field==='vwap'?field:'alignment']:typeof indicator==='boolean'?(indicator?'aligned':'conflict'):null})[field];
    const diff=typeof observed==='number'?observed-parseFloat(target):null;
    const passed=diff===null?observed===target:op==='='?Math.abs(diff)<1e-9:op==='>='?diff>=-1e-9:diff<=1e-9;
    const result=observed==null?'Unavailable':passed?'Match':'Conflict';
    const readingText=observed==null?'No eligible reading':contractField?Number(observed.toFixed(6))+(percent?'%':'')+' at contract capture':configured?observed+' configured':String(observed);
    return {title:result+' · '+pattern,detail:readingText};
  });
  const conflicts=rows.filter(row=>row.title.startsWith('Conflict')).length;
  const unknown=rows.filter(row=>!/^Match|^Conflict/.test(row.title)).length;
  const subject=setup?[setup.marketKey,setup.timeframe,setup.sessionDate,'rules '+(setup.version?'v'+setup.version:'default')].join(' · '):'No single dated setup';
  return {id:'rule-check',title:'Playbook checks',route:'ask',source:lesson.title,rows,status:unknown||rules.length!==rows.length?'partial':'ok',limited:checks.length>rows.length,
    message:subject+'. '+conflicts+' conflicts · '+unknown+' unresolved · '+(rules.length-rows.length)+' other lines outside automatic checks.'};
}

export function contractFacts(c){
  const values=contractReading(c);
  if(!values)return null;
  const volume=key=>Number.isSafeInteger(c[key])&&c[key]>=0&&c[key+'At']>=c.at-300000&&c[key+'At']<=c.at+1000?c[key]:null;
  const volumeTotal=volume('volume'),oi=volume('oi');
  const mid=c.bid+(c.ask-c.bid)/2;
  return {bid:c.bid,ask:c.ask,midpoint:mid,spread:c.ask-c.bid,'spread %':100*(c.ask-c.bid)/mid,
    delta:values.Delta,gamma:values.Gamma,theta:values.Theta,vega:values.Vega,'iv %':values['IV %'],
    underlying:values.Underlying,volume:volumeTotal,oi,'volume/oi':oi>0&&volumeTotal!=null?volumeTotal/oi:null,
    'spot minus strike':values.Underlying!=null?values.Underlying-c.strike:null};
}

// Only explicit labels are checked. Unqualified comparison values cannot
// silently inherit the first leg. Percentage gaps use percentage points.
export function verifyFigures(text,evidence){
  const checks=[];
  const comparison=evidence.trackedComparison?.map(contractFacts)??(evidence.sources?.some(s=>s.id==='comparison')?[]:null);
  const facts=!evidence.contractDelta?.reason&&contractFacts(evidence.trackedContract);
  const charts=evidence.chartSnapshots?.filter(chart=>chart.candles?.length)||[];
  const rows=id=>evidence.sources?.find(source=>source.id===id)?.rows||[];
  const contractRows=(a,b,key)=>{
    if(comparison)return [a,b].filter(Boolean).map(slot=>'ABCD'.indexOf(slot));
    const title=['bid','ask','midpoint'].includes(key)?'Bid / ask':key==='spread'?'Spread':
      ['volume','oi','volume/oi'].includes(key)?'Volume / open interest':'Model';
    return [rows('contract').findIndex(row=>row.title?.startsWith(title))];
  };
  function check(sourceId,label,token,expected,[start,end],indices=[],extra={}){
    const decimal=token.split('.')[1]?.length||0;
    const value=Number(token.replaceAll(',','').replace('−','-'));
    const wellFormed=/^[−+-]?(?:\d+|\d{1,3}(?:,\d{3})+)?(?:\.\d+)?$/.test(token);
    const passed=wellFormed&&Number.isFinite(expected)&&Math.abs(expected-value)<=.5*10**(-decimal)+1e-9;
    // Keep offsets rather than matching by numeric value, which can repeat
    // in an unrelated claim. Keep row pointers inside the captured source.
    const records=indices.filter(index=>index>=0&&index<rows(sourceId).length);
    const unsupported=/^(?:[eE][+-]?\d|[kKmMbB]\b|\.\d)/.test(text.slice(end));
    checks.push({sourceId,label,passed:passed&&!unsupported,start,end,records,...extra});
  }
  if(evidence.trackedContract||comparison||evidence.sources?.some(s=>s.id==='contract')){
    const pattern=/\b(volume\/oi|spot minus strike|bid|ask|midpoint|premium mid|spread|delta|gamma|theta|vega|iv|underlying|volume|oi|open interest)\s*(%)?\s*(?:is|of|at|=|:)?\s*(\$?)([−+-]?(?:\d[\d,]*)?\.\d+|[−+-]?\d(?:[\d,]*\d)?)\s*(percentage points?\b|pp\b|%|percent\b|x\b|×)?/dgi;
    for(const match of text.matchAll(pattern)){
      const [,name,mark,dollar,token,suffix]=match;
      const before=text.slice(Math.max(0,match.index-90),match.index);
      if(/\b(?:last|latest) (?:completed|closed) (?:bar |candle )?$/i.test(before))continue;
      const [,a,b]=comparison?/\b(?:contract\s+)?([A-D])(?:\s*(?:minus|[-−])\s*(?:contract\s+)?([A-D]))?\s*[:·]?\s*$/i.exec(before.toUpperCase())||[]:[];
      const key=name.toLowerCase().replace('open interest','oi').replace('premium mid','midpoint');
      const pp=/^(?:pp|percentage point)/i.test(suffix);
      const percent=pp||mark||/^(?:%|percent)$/i.test(suffix);
      const label=percent?key+' %':key;
      const unitOK=(!dollar||!percent&&['bid','ask','midpoint','spread','underlying','spot minus strike'].includes(key))&&
        (!percent||(key==='spread'||key==='iv')&&(b?pp:!pp))&&(!/^[x×]$/i.test(suffix)||key==='volume/oi');
      const value=slot=>comparison?.['ABCD'.indexOf(slot)]?.[label];
      const left=comparison?value(a):facts?.[label],right=value(b);
      const expected=b?(a!==b&&Number.isFinite(left)&&Number.isFinite(right)?left-right:null):left;
      const prefix=a?a+(b?' minus '+b:'')+' ':'';
      check(comparison?'comparison':'contract',prefix+label,token,unitOK?expected:null,match.indices[4],contractRows(a,b,key));
    }
  }
  // A stated midpoint shock is a hypothetical arithmetic input. It never
  // establishes a future price or a model of the underlying.
  if(evidence.trackedContract||comparison){
    const scenario=/\b(?:(?:contract\s+)?([A-D])\s+)?midpoint after ([+−-]\d+(?:\.\d+)?)%\s*=\s*\$?(\d+(?:\.\d+)?)(\s*%)?/dgi;
    for(const match of text.matchAll(scenario)){
      const [,slot,shock,token,percent]=match;
      const leg=slot?.toUpperCase();
      const mid=(comparison?comparison['ABCD'.indexOf(leg)]:!leg&&facts)?.midpoint;
      const move=Number(shock.replace('−','-'));
      const expected=!percent&&Number.isFinite(mid)&&move>=-100&&move<=10000?mid*(1+move/100):null;
      check(comparison?'comparison':'contract',(leg?leg+' ':'')+'midpoint after '+shock+'%',token,expected,
        match.indices[3],contractRows(leg,null,'midpoint'),{scenario:true});
    }
  }
  if(rows('quotes').length){
    const quotes=rows('quotes');
    const indexFor=key=>{
      const matches=quotes.flatMap(({observation},index)=>observation?.symbol===key?.toUpperCase()?[index]:[]);
      return matches.length===1?matches[0]:-1;
    };
    const quote=/\b([A-Z][A-Z0-9.]{0,12})(?: minus ([A-Z][A-Z0-9.]{0,12}))? quote( change)?\s*=\s*(\$?)([−+-]?\d(?:[\d,]*\d)?(?:\.\d+)?)\s*(percentage points?\b|pp\b|%|percent\b)?/dgi;
    for(const match of text.matchAll(quote)){
      const [,first,second,change,dollar,token,unit]=match;
      const indices=[first,second].filter(Boolean).map(indexFor);
      const [left,right]=indices.map(i=>quotes[i]?.observation);
      const field=change?'changePercent':'price';
      const ok=change?!dollar&&(second?/^(?:pp|percentage point)/i:/^(%|percent)$/i).test(unit):!unit;
      const diff=second&&left&&right&&left.symbol!==right.symbol&&Number.isFinite(left[field])&&Number.isFinite(right[field])?
        left[field]-right[field]:null;
      check('quotes',match[0].split('=')[0].trim(),token,ok?(second?diff:left?.[field]):null,match.indices[5],indices);
    }
  }
  if(charts.length){
    const pattern=/\b(?:last|latest) (?:completed|closed) (?:bar |candle )?(open to close|open|close|high|low|range|volume|vwap|ema ?9|ema ?21)\s*(?:is|of|at|=|:)?\s*\$?([−+-]?\d(?:[\d,]*\d)?(?:\.\d+)?)\s*(%|percent\b)?/dgi;
    for(const match of text.matchAll(pattern)){
      const [,raw,token,unit]=match;
      const before=text.slice(Math.max(0,match.index-60),match.index);
      const [,symbol,frame]=/(?:^|\s)((?:[A-Z_]+:)?[A-Z][A-Z0-9.]{0,12})(?:\s+(\d+[mh]|[DWM]))?\s*[:·]?\s*$/.exec(before)||[];
      const options=charts.filter(c=>(!symbol||symbol===c.symbol||symbol===c.symbol?.split(':').at(-1))&&(!frame||frame===c.timeframe));
      const chart=options.length===1?options[0]:null;
      const candle=chart?.candles.findLast(bar=>bar.status==='completed');
      const label=raw.toLowerCase();
      const key=label.replace(' ','');
      const expected=!candle?null:label==='open to close'?unit&&candle.open>0&&Number.isFinite(candle.close)?100*(candle.close/candle.open-1):null:
        unit?null:label==='range'?Number.isFinite(candle.high)&&Number.isFinite(candle.low)?candle.high-candle.low:null:
        candle[key]??candle.indicators?.[key];
      check(chart?.id||'chart',[chart?.symbol,chart?.timeframe,label].filter(Boolean).join(' '),token,expected,match.indices[2],
        [rows(chart?.id).findIndex(row=>row.at&&row.at===candle?.at)],{at:candle?.at});
    }
  }
  return checks;
}
