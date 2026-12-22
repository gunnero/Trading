import {useState} from 'react';
import {readView,writeView} from './useDeskView';
import './setup-wizard.css';

const key='trading-desk.setup-step.v1';
const account=['account','Check account security','Review two-step verification, signed-in sessions and external AI sharing. Keep recovery codes in a private place.'];
const check=['workspace','Verify stored records','Under Storage and recovery, select Verify workspace copy. Review the result before relying on your records. This check leaves your saved data unchanged.'];
const display=['workspace','Set up this browser','Choose the clock and display density or use Import display settings in Workspace profiles. Only a display settings file belongs in that field.'];
const market=['connections','Check your feeds','Expand the sources you use. Check successful reads, access warnings and delays. A saved key alone cannot confirm live data.'];
const lists=['watchlist','Check your symbols','Verify listing exchanges and groups. When restoring a desk, compare your list with the original before editing it.'];
const charts=['charts','Review chart defaults','Check the default timeframe, indicator visibility and drawing color. Existing chart setups keep their own settings.'];
const recovery=['workspace','Check the restored installation','Have the administrator restore a verified backup to an isolated installation with external services disabled. Compare the restore point with Managed release backups before reviewing records.'];
const finish=['overview','Review your session','Open Overview. Check the selected ticker, level dates, exchange clock and quote timestamps. Return to Settings to finish this guide.'];
const guides={new:[account,display,lists,charts,market,check,finish],restore:[recovery,account,check,lists,display,charts,market,finish]};

function resume(){
  const data=readView(key);
  if(Object.hasOwn(guides,data?.mode)&&Number.isInteger(data.step)&&data.step>=0&&data.step<=guides[data.mode].length)return data;
  return null;
}
export function SetupWizard(){
  const [progress,show]=useState(resume);
  const guide=progress&&guides[progress.mode],step=progress?.step;
  const [route,title,body]=guide?.[step]||[];
  const complete=guide&&step===guide.length;
  function move(next){
    writeView(key,next);
    show(next);
  }
  const go=index=>move({mode:progress.mode,step:index});
  const link=route==='overview'?'#overview':'#settings/'+route;
  return <details className="setup-wizard">
    <summary>Set up this desk{progress&&(complete?' · Guide finished':' · Step '+(step+1)+' of '+guide.length)}</summary>
    <section aria-label="Setup guide">
      {!progress?<><p>Choose a guide. Progress stays in this browser. Each step opens the relevant page for your review.</p>
        <div>
          <button className="button" type="button" onClick={()=>move({mode:'new',step:0})}>New installation</button>
          <button className="button" type="button" onClick={()=>move({mode:'restore',step:0})}>After a restore</button>
        </div></>:<>
        <div aria-live="polite"><strong>{complete?'Guide finished':title}</strong>
          <p>{complete?'This records progress through the guide. Check the latest verification results and connection status separately.':body}</p></div>
        {!complete&&<a className="text-button" href={link}>Open {route==='overview'?'Overview':route==='account'?'Account & security':route[0].toUpperCase()+route.slice(1)}</a>}
        <div>
          <button className="button" type="button" disabled={step===0} onClick={()=>go(step-1)}>Back</button>
          {!complete&&<button className="button primary" type="button" onClick={()=>go(step+1)}>{step===guide.length-1?'Finish guide':'Next step'}</button>}
          <button className="text-button" type="button" onClick={()=>move(null)}>Start over</button>
        </div>
      </>}
    </section>
  </details>;
}
