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

// Inventory is a point-in-time report. Keep it separate from deployment receipts.
export function parseInventory(input,now=Date.now()){
  const only=(obj,keys)=>obj&&typeof obj==='object'&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
  const time=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
  if(!only(input,['format','checkedAt','backups'])||input.format!=='desk-inventory-v1'||!time(input.checkedAt)||
    Date.parse(input.checkedAt)>now||!Array.isArray(input.backups)||input.backups.length>5000)return null;
  const seen=new Set(),backups=[];
  for(const item of input.backups){
    if(!only(item,['backupAt','release','activation','files','previousBuild','rehearsal']))return null;
    const {backupAt,release,activation,files,previousBuild,rehearsal}=item;
    if(!time(backupAt)||backupAt>input.checkedAt||seen.has(backupAt)||typeof release!=='string'||
      !/^(?:[a-f0-9]{12}|unknown)$/.test(release)||![activation,files,previousBuild].every(x=>typeof x==='boolean')||
      !['passed','failed','unchecked'].includes(rehearsal)||activation&&release==='unknown'||
      rehearsal==='passed'&&(!activation||!files||!previousBuild))return null;
    seen.add(backupAt);
    backups.push({backupAt,release,activation,files,previousBuild,rehearsal});
  }
  return {checkedAt:input.checkedAt,backups:backups.sort((a,b)=>b.backupAt.localeCompare(a.backupAt))};
}
