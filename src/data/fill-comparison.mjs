import {fillSide} from './journal-chart.mjs';
import {journalDay,journalAccountKey} from './journal.mjs';
import {validDay} from './calendar.mjs';

export const fillColumns=['Firm','Account','Execution ID','Timestamp UTC','Symbol','Expiration','Type','Strike','Multiplier','Side','Quantity','Price'];
const details=['at','symbol','expiration','optionType','strike','multiplier','side','price'];
const contract=['symbol','expiration','optionType','strike','multiplier'];
const same=(a,b,keys)=>keys.every(key=>a[key]===b[key]);

function normalFill(row,line){
  const [firm,account,id,stamp,symbol,expiration,optionType,strike,multiplier,side,quantity,price]=row;
  const valid=n=>/^\d{1,10}(?:\.\d{1,8})?$/.test(n);
  if(![firm,account,id].every(s=>s&&s.length<=80&&!/[\u0000-\u001f]/.test(s))||
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(stamp)||!validDay(stamp.slice(0,10))||
    !/^[A-Z][A-Z0-9.]{0,11}$/.test(symbol)||!validDay(expiration)||!['CALL','PUT'].includes(optionType)||
    !['BUY','SELL'].includes(side)||![strike,multiplier,quantity,price].every(valid)||+strike<=0||
    !Number.isInteger(+multiplier)||+multiplier<1||!Number.isInteger(+quantity)||+quantity<1)
    throw Error('Check execution fields and UTC timestamp in row '+line+'.');
  return {firm,account,id,at:Date.parse(stamp),symbol,expiration,optionType,strike:+strike,multiplier:+multiplier,side,quantity:+quantity,price:+price};
}

// Single-line CSV records. The file never goes into private records or an API.
export function readExecutions(text){
  if(!text||text.length>2e6)throw Error('Choose an execution CSV up to 2 MB.');
  const result=[],field=/(?:"((?:[^"]|"")*)"|([^,"]*))(,|$)/y;
  for(const [i,line] of text.replace(/^\uFEFF/,'').split(/\r\n?|\n/).entries()){
    if(!line.trim()&&i)continue;
    const cells=[];
    let at=0;
    do{
      field.lastIndex=at;
      const parsed=field.exec(line);
      if(!parsed||cells.length>=fillColumns.length)throw Error('Invalid CSV at row '+(i+1)+'.');
      cells.push(parsed[1]===undefined?parsed[2]:parsed[1].replaceAll('""','"'));
      at=field.lastIndex;
      if(!parsed[3])break;
    }while(at<=line.length);
    if(!i){
      if(cells.length!==fillColumns.length||cells.some((name,index)=>name!==fillColumns[index]))throw Error('Use the execution template headings in the original order.');
    }else result.push(normalFill(cells,i+1));
    if(result.length>10000)throw Error('Compare up to 10,000 executions at a time.');
  }
  if(!result.length)throw Error('The statement has no executions.');
  return result;
}

// Flex uses statement wall-clock times. Resolve only unambiguous instants,
// including DST changes, using offsets actually in force around that date.
function reportStamp(raw,fmt){
  const wanted=raw.replace(/^(\d{4})(\d\d)(\d\d);(\d\d)(\d\d)(\d\d)$/,'$1-$2-$3T$4:$5:$6');
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(wanted)||!validDay(wanted.slice(0,10)))throw Error('Flex dates need yyyyMMdd;HHmmss.');
  const base=Date.parse(wanted+'Z');
  if(!Number.isFinite(base))throw Error('Invalid Flex time.');
  const wall=at=>fmt.format(at).replace(' ','T');
  const offsets=new Set([base-86400000,base,base+86400000].map(at=>Date.parse(wall(at)+'Z')-at));
  const possible=[...offsets].map(n=>base-n).filter(at=>wall(at)===wanted);
  if(possible.length!==1)throw Error('Ambiguous or invalid Flex time. Check the report zone.');
  return new Date(possible[0]).toISOString();
}
export function flexExecutionRows(rows,zone){
  if(!zone)throw Error('Select the timezone used by the Flex report.');
  if(!rows.length||rows.length>10000)throw Error('Use a Flex activity report with 1–10,000 option executions.');
  const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  return rows.map((r,i)=>{
    if(r.currency!=='USD'||r.levelOfDetail&&r.levelOfDetail!=='EXECUTION'||!(/^-?\d+$/.test(r.quantity)))
      throw Error('Use execution-level USD option records only.');
    return normalFill(['IBKR',r.accountId,r.ibExecID||r.execID,reportStamp(r.dateTime||r.tradeDate+';'+r.tradeTime,fmt),
      r.underlyingSymbol,r.expiry?.replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3'),r.putCall==='C'?'CALL':r.putCall==='P'?'PUT':'',
      r.strike,r.multiplier,r.buySell,r.quantity.replace(/^-/,''),r.tradePrice??r.price],i+1);
  });
}

export function compareExecutions(trades,statement,month){
  const issues=[],saved=new Map(),source=new Map();
  const account=journalAccountKey(statement[0]);
  if(statement.some(r=>journalAccountKey(r)!==account))throw Error('Compare one firm and account per file.');
  if(statement.some(r=>!journalDay(r.at).startsWith(month)))throw Error('Choose a file covering only '+month+' by Skopje execution date.');
  for(const fill of statement){
    if(!source.has(fill.id))source.set(fill.id,[]);
    source.get(fill.id).push(fill);
  }
  for(const trade of trades){
    if(journalAccountKey(trade)!==account)continue;
    for(const event of ['entry','exit']){
      const when=trade[event+'At'];
      if(!when||!journalDay(when).startsWith(month))continue;
      const id=trade[event+'ExecutionId'];
      const row={id,at:Date.parse(when),symbol:trade.symbol,expiration:trade.expiration,optionType:trade.optionType,
        strike:trade.strike,multiplier:trade.multiplier,quantity:trade.quantity,side:fillSide(trade.position,event).toUpperCase(),price:trade[event+'Price']};
      if(!id){issues.push({row,issue:'Journal execution has no ID'});continue;}
      if(!saved.has(id))saved.set(id,[]);
      saved.get(id).push(row);
    }
  }
  let matched=0;
  for(const id of new Set([...source.keys(),...saved.keys()])){
    const sourceRows=source.get(id),legs=saved.get(id),row=sourceRows?.[0]||legs[0];
    if(sourceRows?.length>1){issues.push({row,issue:'Repeated statement ID × '+sourceRows.length});continue;}
    if(!legs){issues.push({row,issue:'Statement only · no matching journal ID'});continue;}
    if(!sourceRows){issues.push({row,issue:'Journal only · missing from file'});continue;}
    if(!legs.every(leg=>same(leg,legs[0],details))){issues.push({row,issue:'Inconsistent journal legs under one ID'});continue;}
    const total=legs.reduce((n,leg)=>n+leg.quantity,0);
    const differences=[];
    if(!same(row,legs[0],contract))differences.push('Contract differs');
    if(row.side!==legs[0].side)differences.push('Side differs');
    if(row.at!==legs[0].at)differences.push('Time differs');
    if(row.quantity!==total)differences.push('Journal quantity '+total);
    if(row.price!==legs[0].price)differences.push('Journal price '+legs[0].price);
    if(differences.length)issues.push({row,issue:differences.join(' · ')});
    else matched++;
  }
  return {matched,issues,firm:statement[0].firm,account:statement[0].account};
}
