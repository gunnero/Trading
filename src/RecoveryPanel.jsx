import {BackupInventory} from './BackupInventory';
import {useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {mergeReceipts} from './data/recovery-receipts.mjs';
import './recovery-panel.css';

const areas={workspace:'workspace and levels',account:'account and saved history',portfolio:'portfolio',
  ledger:'transfer ledger',journal:'CFD journal',observations:'chain history',records:'saved records',
  attachments:'attachment index or file',charts:'journal charts',drafts:'journal drafts',
  space:'insufficient temporary space',interrupted:'interrupted check'};

function Check({result}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const {checked,failed,revision,databases,records,attachments,charts}=result;
  return <div className="recovery-item">
    <span>{journalStamp(checked)} {zoneLabel}</span>
    {failed?<strong className="amber">Check incomplete · {areas[failed]||'retry needed'}</strong>:
      <strong className="green">{databases?'Copy verified':'Earlier workspace-only check'} · revision {revision}</strong>}
    {databases&&<span>{databases} databases · {records} record files · {attachments} attachments · {charts} charts</span>}
  </div>;
}

function Receipts({rows,request,busy}){
  const [error,setError]=useState(''),[limit,more]=useState(10);
  const {journalStamp,zoneLabel}=useDisplayTime();
  async function read(event){
    const file=event.target.files?.[0];
    if(!file)return;
    event.target.value='';
    setError('');
    try{
      if(file.size>256*1024)throw Error();
      const parsed=JSON.parse(await file.text());
      const verified=mergeReceipts([],Array.isArray(parsed)?parsed:[parsed],Infinity);
      if(!verified)throw Error();
      await request({type:'receipts',items:verified.map(item=>({...item,backupVerifiedAtRelease:true}))});
    }catch{
      setError('Choose a release receipt JSON file up to 256 KiB. Do not upload a backup or private export.');
    }
  }
  return <details>
    <summary>Managed release backups · {rows.length} imported receipts</summary>
    <p>Each managed deployment keeps its verified backup. Import a dated receipt file to review the release history. Existing receipts are kept.</p>
    <label>Import release receipts <input type="file" accept="application/json,.json" onChange={read} disabled={busy}/></label>
    {error&&<p role="alert">{error}</p>}
    <p>Owner-imported records show past verifications. Only the server administrator can confirm current availability and restore a backup.</p>
    {rows.slice(0,limit).map(r=><div className="recovery-item" key={r.backupAt}>
      <span>{journalStamp(r.backupAt)} {zoneLabel}</span>
      <strong>Release {r.release}</strong>
      <span>Receipt verified at release · {journalStamp(r.checkedAt)} {zoneLabel}</span>
    </div>)}
    {rows.length>limit&&<button type="button" className="text-button" onClick={()=>more(limit+20)}>Show older receipts</button>}
  </details>;
}

export function RecoveryPanel({data,busy,request}){
  const {rehearsal:latest,receipts=[]}=data;
  const {journalStamp,zoneLabel}=useDisplayTime();
  return <section className="recovery-panel" aria-label="Backup and recovery">
    <h3>Backup and recovery</h3>
    <p>{receipts.length?'Last imported backup date · '+journalStamp(receipts[0].backupAt)+' '+zoneLabel:'Managed backup dates are available from release receipts.'}</p>
    <Receipts rows={receipts} request={request} busy={busy}/>
    <BackupInventory receipts={receipts}/>
    <p>Check isolated copies of current databases, saved records and attachments. The desk stays online and removes the temporary copies after checking them.</p>
    <button type="button" className="button secondary" disabled={busy} onClick={()=>request({type:'check'})}>Verify workspace copy</button>
    <div role="status">{latest&&<Check result={latest}/>}</div>
    {latest?.failed&&<p>Retry after a minute when saves are complete. If it fails again, keep all backups and review the indicated area before restoring.</p>}
    <details>
      <summary>Coverage and recent checks</summary>
      <p>Each snapshot is checked independently. Checks include SQLite integrity and foreign keys, workspace revision, account records, IBKR journal, Ask DESK, portfolio, transfer ledger, CFD journal and chain history when available.</p>
      <p>The desk also checks the account key’s presence, saved JSON, journal charts and indexed attachment copies. It does not test login, credential decryption, a simultaneous snapshot or a full server backup restore.</p>
      {latest?.history?.length?latest.history.map(r=><Check key={r.checked} result={r}/>):<p>No earlier checks recorded.</p>}
    </details>
  </section>;
}
