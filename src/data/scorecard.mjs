import {marketDay} from './calendar.mjs';
import {journalAccounts,ruleLimits} from './day-recap.mjs';
import {journalStats} from './journal.mjs';

export function scorecards(day,workspace,synced,settings,plans=[]){
  const limits=ruleLimits(settings),matches=new Map(plans.map(row=>[row.id,row]));
  const entered=t=>!!t.entryAt&&marketDay(t.entryAt)===day;
  const closed=t=>!!t.exitAt&&marketDay(t.exitAt)===day;
  return journalAccounts(workspace,synced,t=>entered(t)||closed(t)).map(({trades,...group})=>{
    const unique=new Map();
    for(const t of trades.filter(entered))unique.set(t.entryExecutionId||t.id||t,t);
    const entries=[...unique.values()].sort((a,b)=>Date.parse(a.entryAt)-Date.parse(b.entryAt));
    const stats=journalStats(trades.filter(closed)),rows=[];
    function check(label,pass,trade,detail){
      rows.push({label,pass,symbol:trade?.symbol,at:trade?.entryAt,detail});
    }
    if(limits.entries&&entries.length)check('Entry limit',entries.length<=limits.entries,null,entries.length+' / '+limits.entries);
    if(limits.closes&&stats.closed)check('Close limit',stats.closed<=limits.closes,null,stats.closed+' / '+limits.closes);
    let index=0,net=0,lowest=0,streak=0,lastLoss=null;
    for(const t of entries){
      const at=Date.parse(t.entryAt);
      // Only strictly earlier exits can affect the decision to enter.
      while(index<stats.exits.length&&Date.parse(stats.exits[index].at)<at){
        const p=stats.exits[index++];
        if(net===null||p.cumulativeNet===null){net=null;continue;}
        if(p.cumulativeNet<net){streak++;lastLoss=Date.parse(p.at);}
        else streak=0;
        net=p.cumulativeNet;
        lowest=Math.min(lowest,net);
      }
      if(index){
        const uncertain=net===null;
        if(limits.loss)check('Before daily loss limit',uncertain?null:lowest>-limits.loss,t,limits.loss+' USD');
        if(limits.streak)check('Below loss streak',uncertain?null:streak<limits.streak,t,limits.streak+' losses');
        if(limits.cooldown&&(uncertain||lastLoss!==null))check('Cooldown',uncertain?null:at-lastLoss>=limits.cooldown*60000,t,limits.cooldown+' min');
      }
    }
    let matched=0,ambiguous=0;
    if(group.source==='IBKR sync'){
      for(const t of entries){
        const plan=matches.get(t.id);
        if(plan?.matches>1)ambiguous++;
        if(plan?.matches!==1)continue;
        matched++;
        check('Entry at plan or better',t.position==='long'?t.entryPrice<=plan.entry:t.entryPrice>=plan.entry,t,
          '$'+t.entryPrice+' vs $'+plan.entry);
      }
      for(const t of trades.filter(closed)){
        const plan=matches.get(t.id);
        if(plan?.matches!==1)continue;
        check('Exit within stop',t.position==='long'?t.exitPrice>=plan.stop:t.exitPrice<=plan.stop,
          {symbol:t.symbol,entryAt:t.exitAt},'$'+t.exitPrice+' vs $'+plan.stop);
      }
    }
    const scored=rows.filter(r=>typeof r.pass==='boolean');
    return {...group,rows,entries:entries.length,matched,ambiguous,total:scored.length,passed:scored.filter(r=>r.pass).length};
  });
}
