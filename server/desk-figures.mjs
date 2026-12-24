import {contractReading} from '../src/data/desk-contract.mjs';
import {marketDay} from '../src/data/calendar.mjs';

export function contractFacts(c){
  if(!Number.isFinite(c?.at))return null;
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

// Every check is scoped to a particular occurrence. A matching price cannot
// confirm nearby statements or an identical figure elsewhere in the answer.
const priceFields=new Set(['bid','ask','midpoint','spread','underlying','spot minus strike']);
const scalar=(value)=>Number.isFinite(value)?Number(value.toPrecision(12)).toString():'—';
const difference=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?a-b:null;
const percentage=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>0?100*(a-b)/b:null;
const percentUnit=unit=>/^(?:%|percent|pct)$/i.test(unit);
const pointUnit=unit=>/^(?:pp|percentage points?)$/i.test(unit);
const rawAmount=String.raw`\s*(?<token>[+−-]?\$?[+−-]?(?:\d(?:[\d,]*\d)?(?:\.\d+)?|\.\d+))(?:\s*(?<unit>percentage points?\b|pp\b|percent\b|pct\b|%|x\b|×|basis points?\b|bps?\b|dollars?\b|USD\b|cents?\b|¢|EUR\b|GBP\b|CAD\b))?`;
const claims=pattern=>new RegExp(pattern.source+rawAmount,'dgi');
const contract=claims(/\b(?<name>volume\/oi|spot minus strike|bid|ask|midpoint|premium mid|spread|delta|gamma|theta|vega|iv|underlying|volume|oi|open interest)\b(?<change>\s+change)?\s*(?<mark>%)?\s*(?:is|of|at|was|equals|=|:)?/);
const scenario=claims(/\bmidpoint after (?<shock>[+−-]\d+(?:\.\d+)?)%\s*(?:=|is|:)/);
const quote=claims(/\b(?<first>[A-Z][A-Z0-9.]{0,12})(?: minus (?<second>[A-Z][A-Z0-9.]{0,12}))? quote(?<change> change)?\s*(?:=|is|was|at|:|equals)/);
const candleClaim=claims(/\b(?:last|latest) (?:completed|closed) (?:bar |candle )?(?<field>open to close|close minus vwap|ema ?9 minus ema ?21|open|close|high|low|range|volume|vwap|ema ?9|ema ?21)\b\s*(?:is|of|at|was|equals|=|:)?/);

function amount(match){
  const {token,unit:raw=''}=match.groups;
  const usd=token.includes('$')||/^(usd|dollars?)$/i.test(raw);
  const unit=/^(usd|dollars?)$/i.test(raw)?'':raw;
  const [start,end]=match.indices.groups.token;
  const value=Number(token.replaceAll(',','').replace('−','-').replace('$',''));
  const places=token.split('.')[1]?.length||0;
  const tail=match.input.slice(match.index+match[0].length);
  // Refuse an abbreviated amount or expression. Checking its leading digits
  // alone could incorrectly validate a different unit, a scale or a range.
  const malformed=!/^(?:[+−-]?\$?|\$[+−-])(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(token)||
    !Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER||places>12||
    /^[a-z0-9_]|^[.,]\d|^\s*(?:[%×¢]|[+\-−*/÷]\s*\$?\d|[kmbt]\b|thousand\b|million\b|billion\b|pp\b|bps?\b|percent\b|cents?\b)/i.test(tail);
  return {usd,unit,value,places,malformed,start:start+Number(token.startsWith('$')),end};
}

function quoteAt(row,evidence){
  const item=row?.observation;
  if(!item||item.stale||item.cached||(item.currency&&item.currency!=='USD')||!(item.price>0&&Number.isFinite(item.price)))return null;
  if(evidence.generatedAt){
    const at=Date.parse(item.observedAt),cutoff=Date.parse(evidence.generatedAt);
    if(!(at<=cutoff)||marketDay(at)!==evidence.day)return null;
  }
  return item;
}

function quoteChange(item){
  if(!item)return null;
  // Where the session reference is available, recompute instead of trusting
  // the reported move. A conflicting reported value invalidates the claim.
  if(item.previousClose==null)return item.changePercent;
  const change=percentage(item.price,item.previousClose);
  return change!=null&&(item.changePercent==null||Math.abs(item.changePercent-change)<.005)?change:null;
}

function contractMath(key,facts,item){
  if(!facts)return;
  const bid=scalar(facts.bid),ask=scalar(facts.ask);
  switch(key){
    case 'midpoint':return '('+bid+' + '+ask+') ÷ 2';
    case 'spread':return ask+' − '+bid;
    case 'spread %':return '('+ask+' − '+bid+') ÷ '+scalar(facts.midpoint)+' × 100';
    case 'volume/oi':return scalar(facts.volume)+' ÷ '+scalar(facts.oi);
    case 'spot minus strike':return scalar(facts.underlying)+' − '+scalar(item.strike);
    case 'iv %':return scalar(item.iv)+' × 100';
  }
}

function scope(before){
  const slots=/\b(?:contract\s+)?([A-D])(?:\s*(?:minus|[-−])\s*(?:contract\s+)?([A-D]))?\s*[:·]?\s*$/i.exec(before);
  const prefix=slots?before.slice(0,slots.index):before;
  const symbol=/(?:^|\s|\$)([A-Z][A-Z0-9.]{1,12}|spy|qqq)\s*[:·]?\s*$/.exec(prefix)?.[1]?.toUpperCase();
  const ambiguous=/\b(?:[A-Z]|[A-Z][A-Z0-9.]{1,12})\s*(?:minus|[-−])\s*$/i.test(prefix)||
    /(?:^|\s)[A-Z]{2,12}\s+[A-Z]{2,12}\s*$/.test(prefix);
  return {a:slots?.[1].toUpperCase(),b:slots?.[2]?.toUpperCase(),symbol,ambiguous};
}

const priorLabels={midpoint:'Premium mid',underlying:'Underlying',spread:'Spread %',iv:'IV %',
  delta:'Delta',gamma:'Gamma',theta:'Theta',vega:'Vega'};

export function verifyFigures(text,evidence){
  const checks=[];
  const source=id=>evidence.sources?.find(s=>s.id===id);
  const rows=id=>source(id)?.rows||[];
  const unusable=id=>['stale','unavailable','error'].includes(source(id)?.status);
  const comparison=evidence.trackedComparison??(source('comparison')?[]:null);
  const sourceId=comparison?'comparison':'contract';
  const available=item=>{
    if(!item||unusable(sourceId)||!Number.isFinite(item.at))return null;
    const age=Date.parse(evidence.generatedAt)-item.at;
    if(evidence.generatedAt&&!(age>=-1000&&age<=15000))return null;
    return contractFacts(item);
  };
  const entries=comparison||[evidence.contractDelta?.reason?null:evidence.trackedContract];
  const facts=entries.map(available);
  const slotIndex=slot=>comparison?'ABCD'.indexOf(slot):slot?-1:0;
  const record=key=>rows('contract').findIndex(row=>row.title?.startsWith(
    ['bid','ask','midpoint'].includes(key)?'Bid / ask':key==='spread'?'Spread':
      ['volume','oi','volume/oi'].includes(key)?'Volume / open interest':'Model'));
  function check(id,label,match,expected,indices,extra={}){
    const {value,places,malformed,start,end}=amount(match);
    const tolerance=.5*10**-Math.max(places,1)+Number.EPSILON*Math.abs(expected)*4;
    // A coarse rounding must never reverse the sign or hide a nonzero
    // difference. Integer counts are exact.
    const passed=!malformed&&Number.isFinite(expected)&&Math.sign(expected)===Math.sign(value)&&
      Math.abs(expected-value)<=tolerance;
    const records=indices.filter(i=>i>=0&&i<rows(id).length);
    checks.push({sourceId:id,label,passed,start,end,records,...extra});
  }
  for(const m of text.matchAll(contract)){
    const before=text.slice(Math.max(0,m.index-90),m.index);
    if(/\b(?:last|latest) (?:completed|closed) (?:bar |candle )?$/i.test(before))continue;
    const {a,b,symbol,ambiguous}=scope(before);
    if(!evidence.trackedContract&&!comparison&&!source('contract')&&!a&&
       !/^(?:bid|ask|midpoint|premium mid|spread|delta|gamma|theta|vega|iv|volume\/oi|spot minus strike)$/i.test(m.groups.name))continue;
    const {usd,unit}=amount(m);
    const {name,mark,change}=m.groups;
    const key=name.toLowerCase().replace('open interest','oi').replace('premium mid','midpoint');
    const pp=pointUnit(unit),percent=!!mark||percentUnit(unit);
    const field=key+(percent||pp?' %':'');
    const i=slotIndex(a),j=b?slotIndex(b):-1;
    const left=facts[i]?.[field],right=facts[j]?.[field];
    const indices=comparison?(b?[i,j]:[i]):[record(key)];
    let valid=!ambiguous&&(!symbol||entries[i]?.symbol===symbol)&&(!usd||priceFields.has(key)&&!unit&&!mark);
    let expected,formula;
    if(change){
      const row=evidence.contractDelta?.rows?.find(r=>r.label===priorLabels[key]);
      const points=key==='spread'||key==='iv';
      const current=facts[i]?.[key+(points?' %':'')];
      valid=valid&&!comparison&&!a&&Number.isFinite(row?.value)&&Number.isFinite(current)&&
        Math.abs(row.value-current)<=Number.EPSILON*Math.max(1,Math.abs(current))*4&&(points?pp&&!mark:!unit&&!mark||
        percent&&['midpoint','underlying'].includes(key));
      expected=percent?percentage(current,row?.old):difference(current,row?.old);
      formula=percent?'('+scalar(current)+' − '+scalar(row?.old)+') ÷ '+scalar(row?.old)+' × 100':scalar(current)+' − '+scalar(row?.old);
      indices.unshift(rows('contract').findIndex(row=>row.title?.startsWith('Comparison since')));
    }else{
      const unitOK=pp||percent?(key==='spread'||key==='iv')&&(b?pp&&!mark:!pp&&(!unit||percentUnit(unit))):
        !unit||key==='volume/oi'&&/^[x×]$/i.test(unit);
      valid=valid&&unitOK&&(!b||a!==b);
      expected=b?difference(left,right):left;
      formula=b?scalar(left)+' − '+scalar(right):contractMath(field,facts[i],entries[i]);
    }
    const prefix=a?a+(b?' minus '+b:'')+' ':'';
    const label=prefix+key+(change?' change':'')+(pp?' (pp)':percent?' %':'');
    check(sourceId,label,m,valid?expected:null,indices,{formula});
  }
  for(const m of text.matchAll(scenario)){
    const {shock}=m.groups;
    const {a:leg,b,symbol,ambiguous}=scope(text.slice(Math.max(0,m.index-90),m.index));
    const {unit}=amount(m),i=slotIndex(leg);
    const move=Number(shock.replace('−','-')),mid=facts[i]?.midpoint;
    const expected=!ambiguous&&!b&&!unit&&(!symbol||symbol===entries[i]?.symbol)&&Number.isFinite(mid)&&move>=-100&&move<=10000?mid*(1+move/100):null;
    check(sourceId,(leg?leg+' ':'')+'midpoint after '+shock+'%',m,expected,[comparison?i:record('midpoint')],
      {scenario:true,formula:scalar(mid)+' × (1 + '+shock+' ÷ 100)'});
  }
  const quotes=rows('quotes');
  const indexFor=symbol=>{
    const matches=quotes.flatMap(({observation},index)=>observation?.symbol===symbol.toUpperCase()?[index]:[]);
    return matches.length===1?matches[0]:-1;
  };
  for(const m of text.matchAll(quote)){
    const {first,second,change}=m.groups;
    const {usd,unit}=amount(m);
    const indices=[first,second].filter(Boolean).map(indexFor);
    const [left,right]=indices.map(i=>quoteAt(quotes[i],evidence));
    const valid=!unusable('quotes')&&(!second||left?.symbol!==right?.symbol)&&
      (change?!usd&&(second?pointUnit(unit):percentUnit(unit)):!unit);
    const a=change?quoteChange(left):left?.price,b=change?quoteChange(right):right?.price;
    const expected=second?difference(a,b):a;
    const formula=second?scalar(a)+' − '+scalar(b):change&&left?.previousClose?
      '('+scalar(left.price)+' − '+scalar(left.previousClose)+') ÷ '+scalar(left.previousClose)+' × 100':undefined;
    const label=first.toUpperCase()+(second?' minus '+second.toUpperCase():'')+' quote'+(change?(second?' change (pp)':' change %'):'');
    check('quotes',label,m,valid?expected:null,indices,{formula});
  }
  const charts=evidence.chartSnapshots?.filter(chart=>chart.candles?.length)||[];
  for(const m of text.matchAll(candleClaim)){
    const {usd,unit}=amount(m);
    const before=text.slice(Math.max(0,m.index-60),m.index);
    const [,ticker,frame]=/(?:^|\s|\$)((?:[A-Z_]+:)?[A-Z][A-Z0-9.]{0,12}|spy|qqq)?(?:\s*(\d+[mh]|[DWM]))?\s*[:·]?\s*$/.exec(before)||[];
    const symbol=ticker?.toUpperCase();
    const options=charts.filter(c=>(!symbol||symbol===c.symbol||symbol===c.symbol?.split(':').at(-1))&&(!frame||frame===c.timeframe));
    const chart=options.length===1?options[0]:null;
    const bar=chart?.candles.findLast(b=>b.status==='completed');
    const field=m.groups.field.toLowerCase();
    let valid=bar&&!unusable(chart.id)&&(!chart.chartStatus||chart.chartStatus==='ok')&&!chart.coverage?.hasGaps&&
      (!usd||!unit&&field!=='volume'&&(!chart.currency||chart.currency==='USD'))&&
      (!bar.closedAt||!evidence.generatedAt||Date.parse(bar.closedAt)<=Date.parse(evidence.generatedAt));
    let expected,formula;
    if(bar){
      const key=field.replaceAll(' ','');
      const {indicators={}}=bar;
      const pair={
        opentoclose:[bar.close,bar.open],
        closeminusvwap:[bar.close,indicators.vwap],
        ema9minusema21:[indicators.ema9,indicators.ema21],
        range:[bar.high,bar.low],
      }[key];
      if(field.includes('vwap')&&['stale','unavailable'].includes(chart.vwapStatus))valid=false;
      if(pair){
        const [a,b]=pair;
        valid=valid&&(!unit||percentUnit(unit)&&field!=='range')&&(field!=='range'||a>=b);
        expected=unit?percentage(a,b):difference(a,b);
        const diff=scalar(a)+' − '+scalar(b);
        formula=unit?'('+diff+') ÷ '+scalar(b)+' × 100':diff;
      }else if(!unit)expected=bar[key]??indicators[key];
    }
    const label=[chart?.symbol,chart?.timeframe,field,unit&&'%'].filter(Boolean).join(' ');
    check(chart?.id||'chart',label,m,valid?expected:null,
      [rows(chart?.id).findIndex(row=>row.at&&row.at===bar?.at)],{at:bar?.at,formula});
  }
  // Never pass through a raw numeric equation that lacks a named data
  // source. A calculator alone could validate invented inputs.
  const equation=/\d[%)]?\s*[-−+*/×÷]\s*\(?\$?[−+-]?\d[\d,.%)]*\s*(?:=|≈|equals\b)\s*\$?[−+-]?\d+(?:\.\d+)?/gi;
  for(const hit of text.matchAll(equation)){
    checks.push({label:'unattributed calculation',passed:false,start:hit.index,end:hit.index+hit[0].length});
  }
  return checks.sort((a,b)=>a.start-b.start);
}
