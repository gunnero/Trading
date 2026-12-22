import {currentBuild} from './build-status';
import {diagnostics} from './data/diagnostics.mjs';
import {apiFetch} from './auth-client';
import {useConnectionStatus} from './useConnectionStatus';

async function readHealth(){
  const response=await apiFetch('/api/service/health',{signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('Service status unavailable.');
  return response.json();
}

function download(info){
  const report=diagnostics({build:currentBuild,info,online:navigator.onLine,agent:navigator.userAgent,
    navigation:performance.getEntriesByType('navigation')[0]});
  const file=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);
  link.download='desk-diagnostics-'+report.generatedAt.slice(0,10)+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}

export function ServiceHealth(){
  const {state:info,error,refresh}=useConnectionStatus(readHealth,60000,{visibleOnly:true});
  const minutes=Math.floor((info?.uptimeSeconds||0)/60);
  return <section className="workspace-panel" aria-labelledby="service-heading">
    <h2 id="service-heading">Service health</h2>
    {error?<p role="status" className="amber">Status unavailable. Retrying automatically.</p>:
      !info?<p role="status">Checking service…</p>:<>
      <dl className="workspace-display-fields">
        <div><dt>Uptime</dt><dd>{Math.floor(minutes/60)}h {minutes%60}m</dd></div>
        <div><dt>API response time · 95th percentile</dt><dd>{info.p95Ms==null?'—':info.p95Ms+' ms'}</dd></div>
        <div><dt>Server errors</dt><dd className={info.failed?'amber':''}>{info.failed} of {info.completed} responses</dd></div>
        <div><dt>Interrupted requests</dt><dd>{info.interrupted}</dd></div>
        <div><dt>Storage free</dt><dd className={!info.disk||info.disk.freeMiB<10240?'amber':''}>
          {info.disk?(info.disk.freeMiB/1024).toFixed(1)+' GiB · '+info.disk.freePercent+'%':'Unavailable'}</dd></div>
      </dl>
      <p className="workspace-note">Response times cover the last {info.samples} requests. Counts reset on restart. Release backup checks are recorded separately on the server.</p>
    </>}
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <button className="button" type="button" onClick={refresh}>Refresh status</button>
      <button className="button" type="button" onClick={()=>download(error?null:info)}>Download diagnostics</button>
    </div>
    <p className="workspace-note">The JSON file includes the time, app build, browser family, connection status, page load time and available service metrics. It stays on your device.</p>
  </section>;
}
