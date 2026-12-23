import {financialExport} from './financial-export';
import {useRef,useState} from 'react';
import {apiFetch} from './auth-client';
import {tarJSON,browserPreferences} from './data/desk-archive.mjs';
import {saveReport} from './DeskLibrary';

export function WorkspaceExport(){
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [portfolio,setPortfolio]=useState(false),[bank,setBank]=useState(false);
  const request=useRef(null);
  async function download(){
    if(request.current||!confirm('Download an unencrypted archive with private journals, conversations, trading records, screenshots and preferences'+(portfolio?', portfolio balances and plans':'')+(bank?', bank transactions and receipts':'')+' to this device?'))return;
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);setMessage('Preparing private archive…');
    try{
      const settings=tarJSON('browser-preferences',browserPreferences(localStorage));
      const extra=await financialExport({portfolio,bank,signal:controller.signal});
      const response=await apiFetch('/api/owner-controls',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'archive',portfolio})});
      if(!response.ok||!response.headers.get('content-type')?.startsWith('application/x-tar'))throw Error();
      const records=await response.blob();
      if(records.size<2048||records.size%512)throw Error();
      if(extra.expired())throw Error('locked');
      if(controller.signal.aborted)throw Error('cancelled');
      saveReport(new Blob([...settings,...extra.parts,records]),'trading-desk-'+new Date().toISOString().slice(0,10)+'.tar','application/x-tar');
      setMessage('Download started. Keep the archive private.');
    }catch(error){
      setMessage(controller.signal.aborted?'Download cancelled.':error.message==='locked'?'Unlock Transfers in this tab and retry. No file was saved.':'Could not finish the archive. Check available storage and retry after saves finish.');
    }finally{request.current=null;setBusy(false);}
  }
  return <details><summary>Workspace archive with attachments</summary>
    <p>Unencrypted TAR with saved workspace, level history, plans, journals, IBKR fills, CFD records, attachments, chart images, lessons, chats and preferences from this browser. Large archives need space on this device.</p>
    <p>Optional private records require separate selection. Credentials and session tokens are always excluded.</p>
    <label><input type="checkbox" disabled={busy} checked={portfolio} onChange={e=>setPortfolio(e.target.checked)}/> Include portfolio accounts, holdings, history, plans and alerts</label>
    <p><label><input type="checkbox" disabled={busy} checked={bank} onChange={e=>setBank(e.target.checked)}/> Include bank transactions, review rules, expenses and receipts</label></p>
    {bank&&<p>Requires an active <a href="#settings/transfers">Transfers unlock</a> in this tab through the end of the download.</p>}
    <button className="button secondary" type="button" disabled={busy} onClick={download}>Download workspace archive</button>
    {busy&&<button type="button" className="text-button" onClick={()=>request.current?.abort()}>Cancel download</button>}
    {message&&<p role="status">{message}</p>}
  </details>;
}
