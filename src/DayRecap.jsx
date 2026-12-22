import {ReportBody} from './ClosingReport';
import {StrategyAnalytics} from './StrategyAnalytics';
import {Scorecard} from './Scorecard';
import {WeeklyReport} from './WeeklyReport';
import DailyRisk from './DailyRisk';
import PersonalHeatmap from './PersonalHeatmap';
import {useMemo,useState} from 'react';
import {Modal} from './DeskModal';
import {useDisplayTime} from './DisplayTime';
import {useRecords} from './useRecapRecords';
import {DecisionTimeline} from './DecisionTimeline';
import {marketDay,validDay} from './data/calendar.mjs';
import {tradingDay} from './data/market-session.mjs';
import {contractLabel} from './data/option-chain.mjs';
import {observedActivity} from './data/activity-records.mjs';
import {money} from './data/journal.mjs';
import {recapDate,recapResults,ruleGroups} from './data/day-recap.mjs';
import './day-recap.css';

const strategyData=x=>Array.isArray(x?.rows);
const journalData=x=>Array.isArray(x?.journal?.trades);
const count=new Intl.NumberFormat('en-US').format;
function Records({rows,render}){
  return <>{rows.slice(0,4).map(render)}{rows.length>4&&<details>
    <summary>Show {rows.length-4} more</summary>{rows.slice(4).map(render)}
  </details>}</>;
}

export default function DayRecap({risk,trades,onClose,navigate}){
  const {clockTime,zoneLabel,journalStamp}=useDisplayTime();
  const [view,setView]=useState(risk?'Daily risk':'Summary');
  const [opened]=useState(Date.now);
  const [day,select]=useState(()=>risk?marketDay(opened):recapDate(opened));
  const strategy=useRecords('/api/desk/strategy',strategyData);
  const ibkr=useRecords('/api/journal/ibkr',journalData);
  const groups=useMemo(()=>(view==='Daily risk'?ruleGroups:recapResults)(day,trades||[],ibkr?.journal?.trades||[]),[day,trades,ibkr,view]);
  const rows=(strategy?.rows||[]).filter(r=>r.day===day);
  const setups=rows.filter(r=>r.qualified).sort((a,b)=>b.confirmedAt-a.confirmedAt);
  const coverage=strategy?.coverage?.find(c=>c.day===day);
  const activity=observedActivity(day);
  const session=tradingDay(day);
  const during=session.kind==='session'&&opened<Date.parse(session.optionsClose);
  return <Modal title="End-of-day recap" subtitle={'New York session · Times in '+zoneLabel} onClose={onClose} wide className="day-recap">
    <div className="dr-body">
      <div className="dr-line">
        <label>Session <input type="date" aria-label="Recap date" value={day} max={marketDay(Date.now())}
          onChange={e=>{if(validDay(e.target.value)&&e.target.value<=marketDay(Date.now()))select(e.target.value);}}/></label>
        <span>{during?'In progress · Opened '+clockTime(opened,true):'Recorded observations'} · {zoneLabel}</span>
      </div>
      <div className="dr-nav" role="group" aria-label="Recap views">
        {['Summary','Timeline','Strategy analytics','Performance heatmap','Daily risk','Scorecard','Weekly report'].map(v=><button key={v} className={'button '+(view===v?'primary':'secondary')} aria-pressed={view===v} onClick={()=>setView(v)}>{v}</button>)}
      </div>
      {view==='Strategy analytics'?<StrategyAnalytics day={day} workspace={trades||[]} ibkr={ibkr}/>:view==='Timeline'?<DecisionTimeline workspace={trades||[]} key={day} day={day} strategy={strategy} ibkr={ibkr}/>:view==='Scorecard'?<Scorecard key={day} day={day} workspace={trades||[]} ibkr={ibkr}/>:view==='Weekly report'?<WeeklyReport day={day} trades={trades} ibkr={ibkr}/>:view==='Daily risk'?<DailyRisk day={day} groups={groups} ibkr={ibkr}/>:view==='Performance heatmap'?<PersonalHeatmap day={day} trades={trades} ibkr={ibkr}/>:<>
      {session.kind==='session'&&!during&&<section>
        <h3>End-of-day report</h3>
        <ReportBody day={day} trades={trades} strategy={strategy} ibkr={ibkr}/>
      </section>}
      <section>
        <div className="dr-line"><h3>Journal results</h3><button className="text-button" onClick={()=>navigate('journal/review/'+day)}>Session review</button></div>
        <p>USD options closed on this date. Results stay separate by source and account.</p>
        {groups.map(({key,source,firm,account,stats:s})=>{
          const gross=s.missingFees>0,result=gross?s.gross:s.net;
          return <div className="dr-row" key={key}>
            <div><strong>{firm} · {account}</strong><small>{source} · {s.closed} closed · {s.wins} won / {s.losses} lost / {s.breakeven} flat before fees</small></div>
            <div><strong className={result>0?'green':result<0?'red':''}>{money(result)}</strong><small>{gross?'Gross · fees missing':'Net after fees'}</small></div>
          </div>;
        })}
        {!groups.length&&ibkr!==null&&<p>No closed trades found in available records.</p>}
      </section>
      <section>
        <div className="dr-line"><h3>Break and retest</h3><button className="text-button" onClick={()=>navigate('journal/strategy')}>Strategy history</button></div>
        {!strategy?<p>{strategy===null?'Loading saved observations…':'Strategy records unavailable.'}</p>:<>
          <p>{setups.length} confirmed · {rows.length-setups.length} indicator conflicts · {coverage?
            coverage.scans+' scans, '+coverage.gaps+' with gaps':'No scan coverage recorded'}</p>
          {strategy.truncated&&<small>Limited to the latest 1,000 observations.</small>}
          <Records rows={setups} render={r=><div className="dr-row" key={r.id}>
            <div><strong>{r.symbol} · {r.direction}</strong><small>{r.frame} · {r.source}</small></div>
            <div>{clockTime(r.confirmedAt*1000,true)}<small>{r.decision||'No decision recorded'}</small></div>
          </div>}/>
        </>}
      </section>
      <section>
        <h3>Unusual options activity</h3>
        <p>Highest qualifying IBKR volume seen per out-of-the-money contract while the chain was visible. Open interest is from the same reading.</p>
        {activity?.length?<Records rows={activity} render={r=><div className="dr-row" key={r.key}>
          <div><strong className={r.right==='C'?'green':'red'}>{contractLabel(r)}</strong><small>Expires {r.expiry} · {clockTime(r.at,true)}</small></div>
          <div><strong>{count(r.volume)} volume</strong><small>{count(r.oi)} open interest</small></div>
        </div>}/>:<p>{activity?'No matches recorded here for this date.':'Browser history unavailable.'}</p>}
        <small>This browser only · Up to 60 contracts per day for the latest 20 recorded sessions. Coverage is partial.</small>
      </section>
      </>}
      <footer>
        <small>{ibkr===null?'Loading IBKR journal…':!ibkr?'IBKR journal unavailable.':ibkr.lastSuccess?
          'IBKR last sync '+journalStamp(ibkr.lastSuccess)+' '+zoneLabel:'No IBKR sync time recorded.'}</small>
        {ibkr?.message&&<small className="amber">{ibkr.message}</small>}
      </footer>
    </div>
  </Modal>;
}
