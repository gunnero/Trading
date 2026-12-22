// Only sanitized, dated confirmations can be imported. They are an owner's
// historical record, never proof of the host's current backup inventory.
export function mergeReceipts(current,imported,now=Date.now()){
  if(!Array.isArray(imported)||!imported.length||imported.length>1000)return null;
  const allowed=['checkedAt','backupAt','release','backupVerifiedAtRelease','ageHours'];
  const time=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
  const byTime=new Map(current.map(r=>[r.backupAt,r]));
  for(const item of imported){
    if(!item||Object.keys(item).some(k=>!allowed.includes(k))||item.backupVerifiedAtRelease!==true||
      typeof item.release!=='string'||!/^[a-f0-9]{12}(?:[a-f0-9]{28})?$/.test(item.release)||
      !time(item.backupAt)||!time(item.checkedAt)||item.backupAt>item.checkedAt||Date.parse(item.checkedAt)>now)return null;
    const {backupAt,checkedAt}=item,release=item.release.slice(0,12);
    const previous=byTime.get(backupAt);
    if(previous&&previous.release!==release)return null;
    if(!previous||previous.checkedAt<checkedAt)byTime.set(backupAt,{backupAt,checkedAt,release});
  }
  return [...byTime.values()].sort((a,b)=>b.backupAt.localeCompare(a.backupAt));
}
