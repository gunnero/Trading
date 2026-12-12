import {useState} from 'react';
import {CaretDown, ListChecks} from '@phosphor-icons/react';
import {useDisplayTime} from './DisplayTime';
import {stageLabel,setupSource} from './data/retests.mjs';
import {explainSetup} from './data/setup-explanation.mjs';
import './setup-explanation.css';

const status = {passed:'Passed', failed:'Failed', pending:'Pending', unavailable:'Unavailable'};

function waitingReason(result){
  const failed=result.checks?.find(check=>check.passed===false);
  return ({
    'waiting-break':'No close beyond the full zone',
    'waiting-retest':'Needs a separate touch and close',
    retesting:result.confirmedAt?'Quote returned to the zone':'Waiting for a close beyond the edge',
    'indicator-conflict':(failed?.name||'Indicator')+' out of alignment',
    'indicators-unavailable':'Missing EMA or VWAP readings',
    extended:'Price exceeds the proximity limit',
    expired:result.lostSide?'A close lost the broken edge':'Window closed',
    invalidated:'Price crossed the opposite edge',
    dated:'Sheet and quote dates differ',
    insufficient:'Missing closed candles',
    'no-levels':'Needs a supply or demand zone',
  })[result.stage];
}

export function SetupExplanation({symbol, result}) {
  const {clockStamp, zoneLabel} = useDisplayTime();
  const [open, setOpen] = useState(false);
  const explanation = open ? explainSetup(result) : null;
  const stamp = seconds => clockStamp(seconds * 1000) + ' ' + zoneLabel;
  const meta = [
    result?.timeframe ? `${result.timeframe} confirmation` : 'Setup confirmation',
    result?.levelDate ? `Levels ${result.levelDate}` : '',
    result?.sessionDate ? `Quote session ${result.sessionDate}` : '',
    result?.through ? `Candles through ${stamp(result.through)}` : '',
  ].filter(Boolean);

  return <div className="setup-overview">
    <div className="setup-at-glance">
      <strong className={result.stage==='confirmed'?'green':''}>{stageLabel(result.stage)}</strong>
      <span>{[result.timeframe,setupSource(result),result.through?'Closed '+stamp(result.through):null,waitingReason(result)].filter(Boolean).join(' · ')}</span>
    </div>
    <details className="setup-explain"  onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><ListChecks size={17}/> <span>Explain this setup</span><CaretDown className="setup-explain-chevron" size={14}/></summary>
    {explanation && <section aria-label={`${symbol} setup explanation`} className="setup-explain-body">
      <p className="setup-explain-lead">{explanation.summary}</p>
      <p className="setup-explain-meta">{[...meta,setupSource(result)].filter(Boolean).join(' · ')}</p>
      <dl className="setup-explain-rules">{explanation.checks.map(check => <div key={check.id} className="setup-explain-rule">
        <dt>{check.label}</dt>
        <dd><strong className={`setup-explain-state ${check.state}`}>{status[check.state]}</strong>
          {check.detail && <span>{check.detail}{check.at && <> {stamp(check.at)}.</>}</span>}</dd>
      </div>)}</dl>
    </section>}
  </details></div>;
}
