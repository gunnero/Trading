import {playbookReport} from './desk-playbook.mjs';
import {contractFacts} from './desk-figures.mjs';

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

export function ruleCheck(lesson,evidence,options){
  return playbookReport(lesson,evidence,contractFacts,options);
}

export {contractFacts,verifyFigures} from './desk-figures.mjs';
