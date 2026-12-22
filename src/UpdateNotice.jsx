import {lazy,useState,useSyncExternalStore} from 'react';
import {availableBuild,subscribeBuild} from './build-status';
import './update-notice.css';

export function UpdateNotice(){
  const next=useSyncExternalStore(subscribeBuild,availableBuild);
  const [dismissed,dismiss]=useState(null);
  if(!next||next===dismissed)return null;
  return <div className="desk-update" role="status">
    <span><strong>Desk update available</strong> · Reload when your work is saved and you’re ready.</span>
    <button type="button" className="button" onClick={()=>dismiss(next)}>Later</button>
  </div>;
}

// A previous tab may refer to a route chunk retired by the latest release.
// Keep the rest of the desk mounted, including unsaved work and active trades.
function PageUnavailable(){
  return <p role="alert">This page could not load. Check your connection, then save your work before reloading.</p>;
}
export function lazyPage(load){
  return lazy(()=>load().catch(()=>({default:PageUnavailable})));
}
