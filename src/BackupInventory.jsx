import {useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {parseInventory} from './data/recovery-receipts.mjs';

export function BackupInventory({receipts}){
  const [inventory,show]=useState(),[error,say]=useState(false),[limit,more]=useState(10);
  const {journalStamp,zoneLabel}=useDisplayTime();
  async function review(e){
    const file=e.target.files?.[0];
    e.target.value='';
    if(!file)return;
    show(null);say(false);more(10);
    try{
      if(file.size>1024*1024)throw Error();
      const result=parseInventory(JSON.parse(await file.text()),Date.now()+60000);
      if(!result)throw Error();
      show(result);
    }catch{say(true);}
  }
  const rows=inventory?.backups;
  const candidates=rows?.filter(r=>r.files&&r.previousBuild&&r.activation&&r.rehearsal!=='failed');
  const times=new Set(rows?.filter(r=>r.activation).map(r=>r.backupAt.slice(0,19)+r.release));
  const missing=inventory&&receipts.filter(r=>r.backupAt<=inventory.checkedAt&&!times.has(r.backupAt.slice(0,19)+r.release));
  return <details>
    <summary>Check retained backups against receipts</summary>
    <p>Open the administrator’s inventory JSON on this device. It stays in this view. Never select a database, backup or account key.</p>
    <label>Review backup inventory <input type="file" accept="application/json,.json" onChange={review}/></label>
    {error&&<p role="alert">Choose a valid inventory report up to 1 MiB.</p>}
    {rows&&<>
      <p>Reported {journalStamp(inventory.checkedAt)} {zoneLabel} · {rows.length} backups · {candidates.length} with recorded verification, required files and previous build</p>
      <p>{missing.length} earlier imported receipts without a matching successful release in this report.</p>
      <p>A passed rehearsal checks copied data. Only a separate recovery test can confirm sign-in and operation.</p>
      {rows.slice(0,limit).map(r=><div className="recovery-item" key={r.backupAt}>
        <span>{journalStamp(r.backupAt)} {zoneLabel} · {r.release}</span>
        <strong className={candidates.includes(r)?'':'amber'}>{r.activation?'Release verified':'Review release'} · {r.files?'Core files present':'Check files'} · {r.previousBuild?'Build present':'Check build'}</strong>
        <span>Copy rehearsal · {r.rehearsal}</span>
      </div>)}
      {rows.length>limit&&<button type="button" className="text-button" onClick={()=>more(limit+20)}>Show more backups</button>}
    </>}
  </details>;
}
