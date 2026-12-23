import {marketDay} from '../src/data/calendar.mjs';
import {tradingDay} from '../src/data/market-session.mjs';

const minute=60000;
const sections={
  Morning:['events','earnings','news','quotes','levels','sentiment'],
  Midday:['quotes','setups','levels','events','news','sentiment'],
  Closing:['quotes','setups','news','earnings','sentiment','events'],
};

export function studyWindow(at){
  const session=tradingDay(marketDay(at));
  if(session.kind!=='session')return null;
  const open=Date.parse(session.open),close=Date.parse(session.close);
  if(at<open-90*minute || at> Date.parse(session.post))return null;
  if(at>=close)return at>=close+5*minute?'Closing':null;
  return at>=open+150*minute?'Midday':'Morning';
}

// Use only dated, read-only briefing sources. No owner questions, accounts,
// external AI, or fabricated reports for earlier missed windows.
export function studySnapshot(briefing,previous=[]){
  const {generatedAt,day,sources}=briefing;
  const phase=studyWindow(Date.parse(generatedAt));
  if(!phase||day!==marketDay(Date.parse(generatedAt))||briefing.topic!=='briefing')return null;
  const items=sections[phase].flatMap(id=>{
    const source=sources.find(s=>s.id===id);
    if(!source)return [];
    const {title,status,asOf,message,rows,limited}=source;
    return [{id,title,status,asOf,message,limited:limited||rows.length>3,
      rows:rows.slice(0,3).map(({title,detail})=>({title:title?.slice(0,180),detail:detail?.slice(0,360)}))}];
  });
  const observations=sources.find(s=>s.id==='quotes')?.rows.flatMap(row=>row.observation?[row.observation]:[])||[];
  const changes=observations.flatMap(current=>{
    const prior=previous.findLast(report=>report.day===day&&report.generatedAt<generatedAt&&
      report.observations?.some(point=>point.symbol===current.symbol&&point.provider===current.provider&&
        Date.parse(point.observedAt)<Date.parse(current.observedAt)));
    if(!prior)return [];
    const point=prior.observations.find(item=>item.symbol===current.symbol);
    const move=(current.price/point.price-1)*100;
    return [current.symbol+' · '+(move>0?'+':'')+move.toFixed(2)+'% since '+prior.phase.toLowerCase()+' · $'+point.price+' → $'+current.price+' · '+current.provider];
  });
  return {day,phase,generatedAt,schedule:briefing.session.schedule,items,observations,changes};
}

export function dailyStudies({store,context,now,background}){
  let active=false,closed=false,error=false;
  const read=()=>{
    try{
      const reports=store.read();
      if(!Array.isArray(reports))throw Error();
      return {reports:reports.slice(-15).reverse(),error};
    }catch{return {reports:[],error:true};}
  };
  const tick=async()=>{
    if(closed||active)return;
    const at=now(),day=marketDay(at),phase=studyWindow(at);
    if(!phase)return;
    active=true;
    try{
      const reports=store.read();
      if(!Array.isArray(reports))throw Error();
      if(reports.some(r=>r.day===day&&r.phase===phase))return;
      const report=studySnapshot(await context(),reports);
      if(closed||report?.phase!==phase||report.day!==day)return;
      store.save([...reports.slice(-14),report]);
      error=false;
    }catch{error=true;}
    finally{active=false;}
  };
  const timer=background?setInterval(tick,3*minute).unref():null;
  return {tick,read,close(){closed=true;clearInterval(timer);}};
}
