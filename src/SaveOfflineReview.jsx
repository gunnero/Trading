import {useRef,useState} from 'react';
import {saveReport} from './DeskLibrary';
import {reviewRows} from './OfflineReview';
import {useDisplayTime} from './DisplayTime';
import reader from './offline-reader.html?raw';

function base64(bytes){
  let text='';
  for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(text);
}

async function encryptedPage(password,records){
  const encoder=new TextEncoder(),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const secret=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},
    secret,{name:'AES-GCM',length:256},false,['encrypt']);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(JSON.stringify(records)));
  return reader.replace('ENCRYPTED_RECORDS',JSON.stringify([salt,iv,new Uint8Array(ciphertext)].map(base64)));
}

export function SaveOfflineReview({workspace}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const [busy,setBusy]=useState(false),[message,show]=useState('');
  const form=useRef(null);
  async function save(event){
    event.preventDefault();
    if(busy)return;
    const fields=new FormData(form.current);
    const password=fields.get('password');
    if(password.trim().length<12||password!==fields.get('repeat'))return show('Use at least 12 characters and enter the same passphrase twice.');
    setBusy(true);
    show('Preparing a private copy…');
    try{
      const snapshot=workspace.savedReview();
      const names=['Journal','Plans','Levels'];
      if(fields.has('ibkr')&&snapshot.ibkr)names.push('IBKR');
      const page=await encryptedPage(password,{
        at:journalStamp(snapshot.at)+' '+zoneLabel,
        broker:names.includes('IBKR')?journalStamp(snapshot.ibkr.at)+' '+zoneLabel:null,
        groups:Object.fromEntries(names.map(name=>[name,reviewRows(name,snapshot.saved,snapshot.ibkr,journalStamp)]))
      });
      saveReport(page,'desk-offline-review.html','text/html');
      show('Download started. Open the saved HTML file in your browser to review it offline.');
      form.current?.reset();
    }catch{show('Cannot create a private copy in this browser. Use a secure browser with Web Crypto support.');}
    finally{setBusy(false);}
  }
  return <details className="workspace-panel offline-save" onToggle={e=>{if(!e.currentTarget.open){form.current?.reset();show('');}}}>
    <summary>Save for offline review</summary>
    <p>Download an encrypted, read-only HTML file with the last saved journal, plans and levels. It works without signing in or connecting to the desk. Later changes require a new copy.</p>
    <p>Choose a unique passphrase. We cannot recover it or revoke downloaded copies when you sign out.</p>
    <form ref={form} onSubmit={save}>
      <label>Offline passphrase<input required type="password" name="password" autoComplete="new-password" minLength={12} maxLength={256}/></label>
      <label>Repeat passphrase<input required type="password" name="repeat" autoComplete="new-password" minLength={12} maxLength={256}/></label>
      {workspace.ibkrReview?.current&&<label><input type="checkbox" name="ibkr"/> Include the loaded IBKR journal</label>}
      <button type="submit" className="button secondary" disabled={busy}>Save offline copy</button>
    </form>
    {message&&<p role="status">{message}</p>}
  </details>;
}
