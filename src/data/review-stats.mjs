import {journalAccountKey,journalDay,journalStats,journalDrawdown,tradeResult,tradeIdentity} from './journal.mjs';

export const reviewKey=t=>'review-'+JSON.stringify([t.firm,t.account,t.id,t.entryAt,t.symbol,t.expiration,t.strike,t.optionType,t.position]);
export function unifiedJournal(local,remote){
  const identities=new Set(),ids=new Set(),accounts=new Map();
  for(const t of [...remote,...local]){
    const account=journalAccountKey(t),id=JSON.stringify([account,t.id]),identity=tradeIdentity(t);
    if(!accounts.has(account))accounts.set(account,{account,firm:t.firm,label:t.account,trades:[],duplicates:[]});
    const group=accounts.get(account);
    if(ids.has(id)||identities.has(identity))group.duplicates.push(t);
    else group.trades.push(t);
    ids.add(id);identities.add(identity);
  }
  return [...accounts.values()];
}

export function accountReview(trades,entries){
  const stats=journalStats(trades);
  const basis=stats.missingFees?'gross':'net';
  const drawdown=journalDrawdown(stats.exits,basis);
  let peak=null,longest=0,low=0;
  for(const row of drawdown){
    low=Math.min(low,row.y);
    if(row.y<0){if(peak===null)peak=Date.parse(row.x);}
    else if(peak!==null){longest=Math.max(longest,Date.parse(row.x)-peak);peak=null;}
  }
  const records=new Map(entries.map(r=>[r.key,r.value]));
  const groups=new Map(),days=new Map();
  let reviewed=0,graded=0,grade=0;
  const rows=trades.filter(t=>t.exitAt).sort((a,b)=>Date.parse(a.exitAt)-Date.parse(b.exitAt));
  function add(name,result){
    if(!groups.has(name))groups.set(name,{name,sum:0,count:0});
    const group=groups.get(name);group.count++;group.sum+=result;
  }
  const outcomes=new Map();
  for(const t of rows){
    const at=Date.parse(t.exitAt);
    outcomes.set(at,(outcomes.get(at)||0)+tradeResult(t)[basis]);
  }
  const points=[...outcomes];
  let streak=0,cursor=0;
  const starts=new Map();
  for(const t of rows.sort((a,b)=>Date.parse(a.entryAt)-Date.parse(b.entryAt))){
    const record=records.get(reviewKey(t));
    const result=tradeResult(t)[basis],entry=Date.parse(t.entryAt),day=journalDay(t.entryAt);
    while(cursor<points.length&&points[cursor][0]<entry){
      const sign=Math.sign(points[cursor++][1]);
      streak=sign===0?0:Math.sign(streak)===sign?streak+sign:sign;
    }
    if(!starts.has(day))starts.set(day,entry);
    if(entry-starts.get(day)>=4*3600000)add('4h+ after first entry',result);
    if(Math.abs(streak)>=2)add(streak>0?'After 2+ wins':'After 2+ losses',result);
    if(record?.emotion)add('Emotion · '+record.emotion,result);
    if(record?.setup)add('Setup · '+record.setup,result);
    if(record){reviewed++;if(record.grade&&Number.isFinite(+record.grade)){graded++;grade+=+record.grade;}}
    const exitDay=journalDay(t.exitAt);
    days.set(exitDay,(days.get(exitDay)||0)+result);
  }
  return {stats,basis,low,longest,unrecovered:peak!==null,reviewed,grade:graded?grade/graded:null,
    positive:[...days.values()].filter(v=>v>0).length,days:days.size,
    expectancy:stats.closed?stats[basis]/stats.closed:null,groups:[...groups.values()]};
}
