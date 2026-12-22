import {useState,useEffect} from 'react';
import {categories} from './settings-navigation';
import {apiFetch} from './auth-client';
import {saveReport} from './DeskLibrary';
import {useDisplayTime} from './DisplayTime';

const words={transfers:'bank receipts costs fx expenses',workspace:'backup storage theme density profiles navigation menu colors shortcuts guides export recovery',account:'login activity password authenticator device sessions revoke privacy AI',connections:'feeds providers IBKR news CNN earnings calendar',charts:'indicators drawings scale candles',watchlist:'symbols import tickers'};
export function SettingsSearch(){
  const [query,change]=useState('');
  const matches=categories.filter(item=>(item.label+' '+words[item.id]).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="settings-find">
    <input type="search" aria-label="Find settings" placeholder="Find settings" value={query} onChange={e=>change(e.target.value)}/>
    {query&&(!matches.length?'No matching section':matches.map(item=><a key={item.id} href={'#settings/'+item.id} onClick={()=>change('')}>{item.label}</a>))}
    <details><summary>Set up this desk</summary>
      <ol>
        <li><a href="#settings/account">Review sign-in security and external AI sharing</a></li>
        <li><a href="#settings/workspace">Choose display settings and check the saved workspace</a></li>
        <li><a href="#settings/watchlist">Review imported listings</a></li>
        <li><a href="#settings/connections">Verify data sources</a></li>
        <li><a href="#overview">Check timestamps and imported levels on Overview</a></li>
      </ol>
    </details>
  </div>;
}
const size=bytes=>(bytes/1048576).toFixed(2)+' MiB';
export function OwnerControls({storage=false}){
  const [data,apply]=useState(null),[busy,set]=useState(false),[error,report]=useState('');
  const {journalStamp,zoneLabel}=useDisplayTime();
  async function request(action){
    if(busy)return;
    set(true);report('');
    try{
      const response=await apiFetch('/api/owner-controls',action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action)}:{});
      const result=await response.json();
      if(!response.ok)throw Error(result.message||'Unable to update. Refresh and retry.');
      if(action?.type==='export')saveReport(JSON.stringify(result),'desk-private-records.json','application/json');
      else apply(result);
    }catch(e){report(e.message);}finally{set(false);}
  }
  useEffect(()=>{request();},[]);
  return <section className="workspace-panel owner-controls">
    <h2>{storage?'Storage and recovery':'Sessions and privacy'}</h2>
    {error&&<p role="alert">{error}</p>}
    <button type="button" className="text-button" disabled={busy} onClick={()=>request()}>{busy?'Working…':'Refresh details'}</button>
    {data&&(storage?<div>
      <p>Databases {size(data.storage.databases)} · Documents {size(data.storage.documents)} · Saved records {size(data.storage.recordFiles)}</p>
      <p>Checks a temporary copy of the workspace database. Managed release backups are kept separately on the server.</p>
      <button className="button secondary" disabled={busy} onClick={()=>request({type:'check'})}>Verify workspace copy</button>
      {data.rehearsal&&<p>Copy verified · revision {data.rehearsal.revision} · {journalStamp(data.rehearsal.checked)} {zoneLabel}</p>}
      <details>
        <summary>History preferences</summary>
        <p>At most 2,500 chain samples are kept. Shorter windows remove older samples on the next live capture. Pausing keeps existing samples. Release backups are unaffected.</p>
        <div className="record-line">
          <label>Chain observations <select aria-label="Chain observations" disabled={busy} value={data.privacy.days??'default'} onChange={e=>{
            const days=e.target.value==='default'?null:Number(e.target.value);
            if(days&&!confirm('Remove samples older than '+days+' days at the next capture?'))return;
            request({type:'retention',days,archiveDays:data.privacy.archiveDays||0});
          }}>
            <option value="default">Count limit only</option><option value="0">Pause capture</option>
            {[1,7,30].map(d=><option key={d} value={d}>{d} day{d===1?'':'s'}</option>)}
          </select></label>
          <label>Auto-archive inactive chats <select aria-label="Auto-archive inactive chats" disabled={busy} value={data.privacy.archiveDays||0} onChange={e=>request({type:'retention',days:data.privacy.days??null,archiveDays:Number(e.target.value)})}>
            <option value="0">Off</option>{[30,90,180].map(d=><option key={d} value={d}>{d} days</option>)}
          </select></label>
        </div>
        <p>Pinned or manually restored chats stay visible. Archiving keeps messages and uses a chat slot. Temporary lesson video files are removed after processing.</p>
      </details>
      <p>Private JSON includes the saved workspace, local journal, reviews, plans, lessons and chats. Download attachments and broker and bank reports separately.</p>
      <button className="text-button" disabled={busy} onClick={()=>{if(confirm('Save private records to this device as an unencrypted file?'))request({type:'export'});}}>Download private records</button>
    </div>:<div>
      <p>Session activity · {zoneLabel}. Browser names are reported by connected clients.</p>
      {data.sessions.map(s=><div className="record-line" key={s.ref}>
        <strong>{s.agent}{s.current?' · This session':''}</strong>
        <span>Signed in {journalStamp(s.created)} · Active {journalStamp(s.active)} · Expires {journalStamp(s.expires)}</span>
        {!s.current&&<button type="button" className="text-button" disabled={busy} onClick={()=>{if(confirm('Sign out this other session?'))request({type:'revoke',ref:s.ref});}}>Revoke session</button>}
      </div>)}
      <label><input type="checkbox" disabled={busy} checked={data.privacy.block} onChange={e=>request({type:'privacy',block:e.target.checked})}/> Block new OpenAI requests for the entire desk</label>
      <p>This covers questions, screenshots and lesson analysis. Existing requests may finish. Local lookups remain available.</p>
      <details><summary>Security history · latest 100 events</summary>
        {data.events.map((item,i)=><p key={i}>{journalStamp(item.at)} · {item.event.replaceAll('_',' ')}</p>)}</details>
    </div>)}
  </section>;
}
