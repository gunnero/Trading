import {addDays,marketDay} from './calendar.mjs';
import {REVIEW_ITEMS} from './journal.mjs';
import {journalBroker} from './journal-brokers.mjs';

export function personalCoach(trades,at,symbols=[]){
  const day=marketDay(at),from=addDays(day,-30),accounts=new Map();
  for(const t of trades){
    if(!Number.isFinite(Date.parse(t.entryAt))||Date.parse(t.entryAt)>at||symbols.length&&!symbols.includes(t.symbol))continue;
    const date=marketDay(t.entryAt);
    if(date<from)continue;
    const broker=journalBroker(t),key=JSON.stringify([broker,t.firm,t.account]);
    if(!accounts.has(key))accounts.set(key,{broker,today:[],prior:[]});
    accounts.get(key)[date===day?'today':'prior'].push(t);
  }
  const rows=[];
  const groups=[...accounts.values()].sort((a,b)=>b.today.length-a.today.length||b.prior.length-a.prior.length);
  for(const [i,{broker,today,prior}] of groups.slice(0,10).entries()){
    const name=({trades:'Vanquish',ibkr:'IBKR',broker:'Trading 212'})[broker]||'Other';
    const habits=[];
    const checks=REVIEW_ITEMS.map(([key,label])=>{
      function count(items){
        const reviewed=items.filter(t=>typeof t.review?.[key]==='boolean');
        const missed=reviewed.filter(t=>!t.review[key]).length;
        return {missed,text:reviewed.length?missed+'/'+reviewed.length+' missed':'unreviewed'};
      }
      const a=count(today),b=count(prior);
      if(a.missed&&b.missed)habits.push(label);
      return label+' · '+a.text+' vs '+b.text;
    });
    const decisions=today.slice().sort((a,b)=>b.entryAt.localeCompare(a.entryAt)).slice(0,8).map(t=>{
      const checks=REVIEW_ITEMS.map(([key])=>key+' '+(t.review?.[key]===true?'yes':t.review?.[key]===false?'missed':'?'));
      return t.symbol+' '+new Date(t.entryAt).toISOString().slice(11,16)+' UTC · '+checks.join(', ');
    });
    const tags=['Early entry','Chased entry','Oversized','Early exit','Late exit'].flatMap(tag=>{
      const count=items=>items.filter(t=>t.tags?.some(v=>v.toLowerCase()===tag.toLowerCase())).length;
      const a=count(today),b=count(prior);
      if(a&&b)habits.push(tag);
      return a||b?[tag+' · '+a+' vs '+b]:[];
    });
    rows.push({title:name+' · Account '+(i+1)+' · '+today.length+' today vs '+prior.length+' earlier',
      detail:[habits.length?'Repeated today · '+habits.join(', '):today.length?'No repeated issue identified in recorded checks and tags.':'No entries today.',
        ...checks,...tags,...decisions,today.length>8?'Latest eight entries shown.':''].filter(Boolean).join('\n')});
  }
  return {rows,limited:groups.length>10,message:day+' New York vs the previous 30 calendar days by entry time, including open trades. '+(rows.length?'Only explicit checks count. Tags can overlap. Compare custom lesson text manually.':'No matching journal entries.')};
}
