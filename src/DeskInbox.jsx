import {SetupLossNotice} from './DeskSetupAlerts';
import {NearbyLevels} from './LevelAlerts';
import {AlertContext} from './AlertRules';
import {deviceNotice} from './device-notices';
import {Delivery,recordOpen} from './AlertDelivery';
import {optionListings} from './data/option-listings.mjs';
import {useEffect,useState} from 'react';
import {useOptions} from './useOptionChain';
import {useDisplayTime} from './DisplayTime';
import {Modal} from './DeskModal';
import {readView} from './useDeskView';
import {inboxRows,alertTarget} from './data/desk-inbox.mjs';
import {useFeed,useMinuteClock} from './Feeds';
import {periodRange,marketDay} from './data/calendar.mjs';

export function DeskInbox({flowEvents=[],clearFlow,invalidations,push,setup,portfolio,onClose,navigate,watchlist,openContract}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const now=useMinuteClock(),[selected,select]=useState('All');
  const calendar=useFeed('/api/calendar?'+new URLSearchParams(periodRange('upcoming',marketDay(now))));
  const [revision,reload]=useState(0);
  const contracts=useOptions('alerts',revision,5000);
  useEffect(()=>{
    for(const rule of contracts.rules||[])if(rule.hit)deviceNotice('contracts',rule.id,'Background contract condition met',rule.hit.at);
  },[contracts.rules]);
  const {recent,upcoming}=inboxRows({setup:setup.feed,portfolio:portfolio.feed,contracts,
    local:readView('trading-desk.contract-history.v1'),events:calendar.data?.events,now});
  const listings=optionListings(watchlist);
  function group(title,list){
    const rows=list.filter(r=>selected==='All'||r.kind===selected);
    return <section>
      <h3>{title} · {rows.length}</h3>
      {!rows.length&&<p>No matching items in the available feeds.</p>}
      {rows.map((r,i)=>{
        const target=r.alert&&alertTarget(r.alert,listings,now);
        return <button key={i} disabled={!!target?.reason} onClick={()=>{recordOpen(r);onClose();if(target)openContract(target);else navigate(r.route);}}>
        <small>{r.kind} · {clockStamp(r.at)} {zoneLabel}</small>
        <strong>{r.title}</strong><span>{r.detail}{target&&' · '+(target.reason||'Open contract')}</span>
      </button>})}
    </section>;
  }
  return <Modal title="Notification center" subtitle="Manage rules, delivery and recent activity." onClose={onClose}>
    <div className="desk-inbox">
      <AlertContext.Provider value={{watchlist,calendar,listings}}>
      {push.problem&&<p role="status" className="push-warning">Background alerts need attention. See Manage monitoring and delivery.</p>}
      <Delivery push={push} now={now} refresh={()=>reload(n=>n+1)} rows={recent} setup={setup} contracts={contracts} go={route=>{onClose();navigate(route);}}/>
      </AlertContext.Provider>
      {flowEvents.length>0&&<details className="nearby-levels">
        <summary>Flow alerts · {flowEvents.length}</summary>
        <button className="text-button" onClick={clearFlow}>Clear flow alerts</button>
        <ul>{flowEvents.map(event=><li key={event.at}><div><strong>{event.title}</strong>
          <p>{clockStamp(event.at)} {zoneLabel} · {event.text}</p></div></li>)}</ul>
      </details>}
      <NearbyLevels/>
      {invalidations&&<SetupLossNotice {...invalidations} onReview={onClose}/>}
      <label>Filter notifications <select value={selected} onChange={e=>select(e.target.value)}>
        {['All','Setup','Contract','Price','Economic'].map(k=><option key={k}>{k}</option>)}
      </select></label>
      <p>Price alerts from the latest 10 portfolio events. High-impact U.S. releases use published schedules, not confirmed results.</p>
      {(!setup.feed||setup.error)&&<p>Setup feed pending or unavailable.</p>}
      {(!portfolio.feed||portfolio.error)&&<p>Portfolio feed pending or unavailable.</p>}
      {!contracts.rules&&<p>Background alerts pending or unavailable.</p>}
      {(!calendar.data||calendar.status!=='ok'||calendar.data.partialCoverage)&&<p>Calendar loading, cached or incomplete.</p>}
      {group('Recent',recent)}
      {group('Scheduled',upcoming)}
    </div>
  </Modal>;
}
