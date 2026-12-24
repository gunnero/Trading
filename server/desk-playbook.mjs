import {reviewRules,satisfies} from '../src/data/desk-playbook.mjs';
import {quoteKey} from '../src/data/quotes.mjs';
import {marketDay} from '../src/data/calendar.mjs';
import {contractLabel} from '../src/data/option-chain.mjs';

function scanReading({field,configured},setup,scan){
  if(!setup)return {reason:scan?.rows?.length>1?'Choose one setup to compare.':'No eligible scan for one dated listing.'};
  if(configured)return {value:setup.rules?.[field==='closes'?'confirm':field],unit:' configured'};
  if(field==='ema'||field==='vwap'){
    const indicator=setup.checks?.find(c=>c.name.toLowerCase().includes(field))?.passed;
    if(setup.rules?.[field]===false)return {reason:field.toUpperCase()+' is disabled in scan settings.'};
    if(typeof indicator!=='boolean')return {reason:'The scan lacks an indicator reading.'};
    return {value:indicator?'aligned':'conflict'};
  }
  if(field==='stage'&&setup.stage==='indicators-unavailable')return {reason:'Indicator data is missing for the setup stage.'};
  if(field==='age')return {value:setup.barsSinceConfirmation,unit:' bars since confirmation',reason:'No confirmed retest to date.'};
  if(field==='distance')return {value:setup.distance,unit:' zone widths from the break edge'};
  return {value:field==='frame'?setup.timeframe?.toLowerCase():setup[field]};
}

function contractReading(rule,evidence,setup,at,contractFacts){
  const {field,slot,target}=rule;
  const index='abcd'.indexOf(slot);
  if(!slot&&(evidence.trackedComparison||evidence.sources.some(s=>s.id==='comparison'))){
    return {reason:'Specify a comparison slot from A to D.'};
  }
  if(!slot&&evidence.contractDelta?.reason)return {reason:'The contract update is unavailable or out of sequence.'};
  const item=slot?evidence.trackedComparison?.[index]:evidence.trackedContract;
  if(!item)return {reason:slot?'Slot '+slot.toUpperCase()+' is missing.':'Attach a contract snapshot.'};
  const listing=item.listing||item.symbol;
  if(listing?.split(':').at(-1)!==item.symbol)return {reason:'Contract symbol and listing differ.'};
  if(setup&&setup.marketKey!==quoteKey({symbol:item.symbol,id:listing,group:'STOCKS'}))return {reason:'Contract and setup listings differ.'};
  if(!Number.isFinite(item.at))return {reason:'Missing contract capture time.'};
  if(setup?.sessionDate&&marketDay(item.at)!==setup.sessionDate)return {reason:'Contract and setup sessions differ.'};
  const captured=contractFacts(item);
  if(!captured)return {reason:'No eligible live quote at capture.'};
  const facts=Number.isFinite(at)?contractFacts({...item,at}):captured;
  if(!facts||item.at>at+1000)return {reason:'Refresh the snapshot. Its quote is stale or out of sequence.'};
  const percent=target.endsWith('%');
  const key=field+(percent?' %':'');
  const value=field==='side'?({C:'call',P:'put'})[item.right]:captured[key]==null?null:facts[key];
  return {value,unit:percent?'%':'',reason:'The requested field is missing, stale or undefined.',
    description:contractLabel(item)+' · '+item.expiry+' · '+new Date(item.at).toISOString()};
}

// Only saved Check lines participate. Suggestions and unsupported text are
// counted separately and never treated as passing rules.
export function playbookReport(lesson,evidence,contractFacts,{includeManual=false}={}){
  if(!lesson?.rules)return null;
  const {checks,issues,lines,skipped,count}=reviewRules(lesson.rules);
  if(!lines||(!checks.length&&!includeManual))return null;
  const scan=evidence.sources.find(s=>s.id==='setups');
  const candidate=scan?.rows?.length===1?scan.rows[0]:null;
  const setup=scan?.status==='unavailable'?null:candidate?.setup||candidate?.waiting;
  const at=Date.parse(evidence.generatedAt);
  const rows=checks.map(({line,number,rule})=>{
    if(!rule)return {title:'Unrecognized',detail:line.slice(0,120),number,result:'skipped'};
    const {contractField,slot,key}=rule;
    const reading=contractField?contractReading(rule,evidence,setup,at,contractFacts):scanReading(rule,setup,scan);
    const {value,unit='',reason,description}=reading;
    if(value==null||typeof value==='number'&&!Number.isFinite(value)){
      return {title:'Unavailable · '+key,detail:reason||'No eligible reading.',number,result:'skipped'};
    }
    const passed=satisfies(value,rule);
    const sourceId=contractField?(slot?'comparison':'contract'):'setups';
    const record=slot?'abcd'.indexOf(slot):contractField?undefined:0;
    const observed=typeof value==='number'?Number(value.toFixed(9)):value;
    return {title:(passed?'Match':'Conflict')+' · '+key,detail:observed+unit+(description?' · '+description:''),
      number,result:passed?'matched':'conflict',sourceId,record};
  });
  const conflicts=rows.filter(row=>row.result==='conflict').length;
  const unknown=rows.filter(row=>row.result==='skipped').length;
  const subject=setup?[setup.sessionDate&&evidence.day&&setup.sessionDate!==evidence.day?'Prior session':'',setup.marketKey,setup.timeframe,setup.sessionDate,setup.version?'Rules v'+setup.version:'Default rules'].filter(Boolean).join(' · '):'No single dated setup';
  const summary={matched:rows.length-conflicts-unknown,conflicts,skipped:unknown+skipped.length,subject,issues,
    manual:skipped.slice(0,20).map(({line,number,reason})=>({number,reason,line:line.slice(0,160)}))};
  const details=[subject,summary.matched+' matched',conflicts+' conflicts',summary.skipped+' skipped'];
  if(issues.length)details.push(issues.length+' incompatible rule pairs');
  if(lines>rows.length)details.push((lines-rows.length)+' other lines outside automatic checks');
  return {id:'rule-check',title:'Playbook checks',route:'ask',source:lesson.title,rows,summary,
    status:summary.skipped||issues.length?'partial':'ok',limited:count>checks.length||skipped.length>20,message:details.join(' · ')+'.'};
}
