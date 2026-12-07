import {fillSide} from './data/journal-chart.mjs';
import {useDisplayTime} from './DisplayTime';
import {optionPremium,duration} from './data/journal.mjs';
import {cfdFillPrice} from './data/trading212-cfd.mjs';
export default function JournalOptionFills({trade,cfd=false}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const prices=[trade.entryPrice,...(trade.exitAt?[trade.exitPrice]:[])],low=Math.min(...prices),high=Math.max(...prices),spread=Math.max(high-low,.05);
  const entry=cfd?cfdFillPrice(trade,'entry'):optionPremium(trade.entryPrice);
  const exit=trade.exitAt?(cfd?cfdFillPrice(trade,'exit'):optionPremium(trade.exitPrice)):null;
  const y=price=>94-(price-low)/spread*52,entryY=y(trade.entryPrice),exitY=trade.exitAt?y(trade.exitPrice):null;
  const clock=value=>clockTime(value,true);
  const fillColor=kind=>fillSide(trade.position,kind)==='buy'?'var(--green)':'var(--red)';
  return <section className="journal-option-fills" aria-label={cfd?'Saved CFD entry and exit':'Exact option executions'}>
    <header><strong>{cfd?'Your CFD entry and exit':'Your option fills'}</strong><span>{cfd?'Trading 212 average entry and recorded close':'Recorded executions · premiums per share'}</span></header>
    <svg viewBox="0 0 400 158" role="img" aria-label={`Exact ${cfd?'CFD':'option'} entry ${entry} at ${clock(trade.entryAt)} ${zoneLabel}${exit?`, exit ${exit} at ${clock(trade.exitAt)} ${zoneLabel}`:'. No exit recorded'}`}>
      <path d="M60 116H340" stroke="var(--border)" strokeWidth="1"/>
      <path d={`M72 ${entryY+7}V116`} stroke={fillColor('entry')} strokeDasharray="3 4"/>
      <circle cx="72" cy={entryY} r="6" fill={fillColor('entry')}/>
      <text x="72" y={entryY-15} textAnchor="middle" fill={fillColor('entry')}>ENTRY {entry}</text>
      <text x="72" y="139" textAnchor="middle" fill="var(--muted)">{clock(trade.entryAt)}</text>
      {exit?<><path d={`M328 ${exitY+7}V116`} stroke={fillColor('exit')} strokeDasharray="3 4"/><circle cx="328" cy={exitY} r="6" fill={fillColor('exit')}/><text x="328" y={exitY-15} textAnchor="middle" fill={fillColor('exit')}>EXIT {exit}</text><text x="328" y="139" textAnchor="middle" fill="var(--muted)">{clock(trade.exitAt)}</text><text x="200" y="80" textAnchor="middle" fill="var(--muted)">{duration((Date.parse(trade.exitAt)-Date.parse(trade.entryAt))/1000)} held</text></>:<text x="270" y="80" textAnchor="middle" fill="var(--muted)">Position open</text>}
    </svg>
    <p>Only your recorded fills are plotted. The price path between them is unavailable.</p>
  </section>;
}
