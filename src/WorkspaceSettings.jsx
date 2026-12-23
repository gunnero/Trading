import {DeskChecks} from './DeskChecks';
import {SaveOfflineReview} from './SaveOfflineReview';
import {DeskGuide} from './DeskGuide';
import {useColors,saveColors} from './appearance';
import {choices} from './data/theme-colors.mjs';
import {WorkspaceProfiles} from './WorkspaceProfiles';
import {DeskDensity} from './DeskDensity';
import {DeskShortcuts} from './DeskShortcuts';
import {NavigationSettings} from './NavigationSettings';
import {ServiceHealth} from './ServiceHealth';
import {useMemo} from 'react';
import {CheckCircle, Clock, DownloadSimple, WarningCircle} from '@phosphor-icons/react';
import {useDisplayTime} from './DisplayTime';
import {useMinuteClock} from './Feeds';
import {timeZones} from './data/display-time.mjs';
import {journalTabs,journalLandingTab,hasOtherJournalImports} from './data/journal-navigation.mjs';
import './workspace-settings.css';

const saveStates = {
  saved: 'Saved automatically',
  pending: 'Unsaved changes',
  saving: 'Saving…',
  loading: 'Loading…',
  conflict: 'Save conflict',
  error: 'Save failed'
};

export function WorkspaceSaveBadge({status}) {
  const needsAttention = status === 'conflict' || status === 'error';
  const Icon = needsAttention ? WarningCircle : status === 'saved' ? CheckCircle : Clock;
  return <span role="status" className="workspace-save-badge" data-state={status}>
    <Icon size={16} weight={status === 'saved' ? 'fill' : 'regular'} aria-hidden="true"/>
    {saveStates[status]}
  </span>;
}

function SessionDisplay({update}) {
  const {settings, clockDate, clockTime} = useDisplayTime();
  const now = useMinuteClock();
  const zones = useMemo(() => timeZones(settings.timeZone), [settings.timeZone]);
  function change(patch) {
    update(current => ({...current, displayTime: {...settings, ...current.displayTime, ...patch}}));
  }

  return <section className="workspace-panel" aria-labelledby="session-display-heading">
    <h2 id="session-display-heading">Session display</h2>
    <dl className="workspace-display-fields">
      <div>
        <dt><label htmlFor="display-time-zone">Time zone</label></dt>
        <dd><select id="display-time-zone" value={settings.timeZone} onChange={event => change({timeZone: event.target.value})}>
          {zones.map(zone => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
        </select></dd>
      </div>
      <div>
        <dt><label htmlFor="display-time-format">Time format</label></dt>
        <dd><select id="display-time-format" value={settings.hourCycle} onChange={event => change({hourCycle: event.target.value})}>
          <option value="h23">24-hour</option><option value="h12">12-hour</option>
        </select></dd>
      </div>
      <div>
        <dt>Trading session</dt>
        <dd className="workspace-market-session">U.S. markets <small>New York exchange time</small></dd>
      </div>
    </dl>
    <div className="session-display-preview">
      <span>Live preview</span>
      <time dateTime={new Date(now).toISOString()}>{clockDate(now)} <strong>{clockTime(now)}</strong></time>
      <small>Daylight saving adjusts automatically.</small>
    </div>
    <p className="workspace-note">Journal entries and imports use Skopje time. Trade reviews use your display settings.</p>
  </section>;
}

export function WorkspaceSettings({workspace,dashboard}) {
  function setTradingNet(showTradingNet) {
    workspace.update(current => ({...current, preferences: {...current.preferences, showTradingNet}}));
  }

  return <>
    <section className="workspace-panel" aria-labelledby="workspace-journal-heading">
      <h2 id="workspace-journal-heading">Journal</h2>
      <dl className="workspace-display-fields">
        <div>
          <dt><label htmlFor="workspace-journal-tab">Default Journal tab</label></dt>
          <dd><select id="workspace-journal-tab" value={journalLandingTab(workspace.data)} aria-describedby="workspace-journal-help"
            onChange={event=>{
              const journalDefaultTab=event.target.value;
              workspace.update(current=>({...current,preferences:{...current.preferences,journalDefaultTab}}));
            }}>
            {journalTabs.filter(({id})=>id!=='other'||hasOtherJournalImports(workspace.data))
              .map(({id,label})=><option key={id} value={id}>{label}</option>)}
          </select></dd>
        </div>
      </dl>
      <p id="workspace-journal-help" className="workspace-note">Choose which tab opens when you select Journal from the navigation.</p>
    </section>
    <section className="workspace-panel" aria-labelledby="workspace-sidebar-heading">
      <h2 id="workspace-sidebar-heading">Sidebar</h2>
      <div className="workspace-switch-row">
        <div>
          <label htmlFor="workspace-trading-net">Show Trading net</label>
          <p id="workspace-net-help">Show the net balance below Fear &amp; Greed. Bank sync and ledger history stay active when hidden.</p>
        </div>
        <input id="workspace-trading-net" type="checkbox" role="switch" aria-describedby="workspace-net-help"
          checked={workspace.data.preferences?.showTradingNet !== false} onChange={event => setTradingNet(event.target.checked)}/>
      </div>
    </section>
    <SessionDisplay update={workspace.update}/>
    <DeskGuide/>
    <DeskChecks/>
    <ServiceHealth/>
    <SaveOfflineReview workspace={workspace}/>
    <WorkspaceProfiles dashboard={dashboard} workspace={workspace}/>
    <DeskDensity/>
    <ThemeChoices/>
    <NavigationSettings/>
    <DeskShortcuts/>
    <section className="workspace-panel workspace-backup" aria-labelledby="workspace-backup-heading">
      <h2 id="workspace-backup-heading">Workspace backup</h2>
      <ul><li>Includes your watchlist, imported levels, drawings, chart settings, plans, journal trades, reviews and notes.</li></ul>
      <button type="button" className="button primary" onClick={workspace.backup}><DownloadSimple size={18}/>Download workspace backup</button>
      <p className="workspace-note">Bank ledger and portfolio records have their own exports. Credentials are excluded.</p>
    </section>
  </>;
}

function ThemeChoices(){
  const colors=useColors();
  return <section className="workspace-panel" aria-labelledby="desk-colors">
    <h2 id="desk-colors">Theme colors</h2>
    <p className="workspace-note">Choose colors for charts and desk controls. Each shade adjusts for light and dark mode.</p>
    <div className="shortcut-settings">{Object.entries(choices).map(([id,[label,options]])=><label key={id}>
      <span style={{color:'var(--'+id+')'}}>● {label}</span>
      <select value={colors[id]} aria-label={label+' color'} onChange={e=>saveColors({...colors,[id]:e.target.value})}>
        <option value="">Default</option>{Object.keys(options).map(name=><option key={name}>{name}</option>)}
      </select>
    </label>)}</div>
    <button type="button" className="button" onClick={()=>saveColors(null)}>Restore theme colors</button>
  </section>;
}
