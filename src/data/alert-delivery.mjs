const deviceTime=at=>[at.getHours(),at.getMinutes()].map(x=>String(x).padStart(2,'0')).join(':');

export function quiet(settings,at){
  if(settings.muteUntil>at.getTime())return true;
  const {start,end}=settings;
  if(!start||!end||start===end)return false;
  const time=deviceTime(at);
  return start<end?time>=start&&time<end:time>=start||time<end;
}

export function deliveryStatus({start,end,muteUntil},at){
  let hours='Quiet hours off';
  if(!!start!==!!end)hours='Quiet hours incomplete. Set both times or clear both';
  else if(start&&start!==end)hours=quiet({start,end},at)?'Quiet hours active':'Outside quiet hours';
  const mute=muteUntil>at.getTime()?'Muted until '+deviceTime(new Date(muteUntil)):'Temporary mute off';
  return hours+' · '+mute;
}

export function allowedSetup(rule,feed,now){
  if(!rule.retest)return true;
  const scan=Date.parse(feed?.lastScan);
  if(!feed?.enabled||feed.scanState!=='ready'||!Number.isFinite(scan)||now-scan>120000||scan>now)return false;
  return feed.alerts?.some(s=>{
    const at=Date.parse(s.confirmedAt);
    return s.listing===rule.listing&&!s.lostAt&&s.direction===rule.retest&&at<=now&&now-at<180000;
  })||false;
}
export const duplicate=(rules,a)=>rules.some(b=>!b.hit&&b.key===a.key&&b.field===a.field&&b.above===a.above&&b.target===a.target&&(b.retest||'')===(a.retest||''));
