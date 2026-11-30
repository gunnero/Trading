import {addDays} from './calendar.mjs';
import {journalDay,journalPeriodRange,localStamp,roundMoney,tradeResult} from './journal.mjs';
import {JOURNAL_ENTRY_GROUPS,journalEntryEvidence} from './journal-coach.mjs';

export function reportRows(trades) {
  return trades.filter(trade => trade.exitAt)
    .sort((left, right) => left.exitAt.localeCompare(right.exitAt))
    .map(trade => ({
      trade, day: journalDay(trade.exitAt), entry: localStamp(trade.entryAt), ...tradeResult(trade),
    }));
}

const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const sum = values => values.reduce((total, value) => total + value, 0);

export function summarizeReport(rows, basis) {
  const count = rows.length;
  const days = new Set(rows.map(row => row.day)).size;
  const contracts = sum(rows.map(row => row.trade.quantity));
  const missingFees = rows.filter(row => row.net === null).length;
  const fees = count && !missingFees ? roundMoney(sum(rows.map(row => row.trade.fees))) : null;
  const gross = count ? roundMoney(sum(rows.map(row => row.gross))) : null;
  const available = count > 0 && (basis === 'gross' || !missingFees);
  const total = available ? basis === 'gross' ? gross : roundMoney(gross - fees) : null;
  const wins = available ? rows.filter(row => row[basis] > 0) : [];
  const losses = available ? rows.filter(row => row[basis] < 0) : [];
  const winning = sum(wins.map(row => row[basis]));
  const losing = -sum(losses.map(row => row[basis]));
  const averageWin = wins.length ? winning / wins.length : null;
  const averageLoss = losses.length ? -losing / losses.length : null;
  const risk = rows.flatMap(row => row.trade.risk !== null && row[basis] !== null ? [row[basis] / row.trade.risk] : []);
  return {
    count, days, contracts, missingFees, fees, total,
    average: available ? total / count : null,
    wins: available ? wins.length : null,
    losses: available ? losses.length : null,
    flat: available ? count - wins.length - losses.length : null,
    winRate: available ? 100 * wins.length / count : null,
    averageWin, averageLoss,
    largestWin: wins.reduce((value, row) => Math.max(value ?? 0, row[basis]), null),
    largestLoss: losses.reduce((value, row) => Math.min(value ?? 0, row[basis]), null),
    profitFactor: losing > 0 ? winning / losing : null,
    payoff: averageWin !== null && averageLoss !== null ? averageWin / -averageLoss : null,
    averageHold: mean(rows.map(row => row.seconds)),
    averageRisk: mean(risk), riskCount: risk.length,
  };
}

export function reportStreaks(outcomes) {
  let win=0,loss=0,maxWin=0,maxLoss=0;
  for(const result of outcomes){
    win=result>0?win+1:0;
    loss=result<0?loss+1:0;
    maxWin=Math.max(maxWin,win);
    maxLoss=Math.max(maxLoss,loss);
  }
  return {maxWin,maxLoss};
}

const moneyDate = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const monthDate = new Intl.DateTimeFormat('en-GB',{month:'short',year:'numeric',timeZone:'UTC'});
export const reportDayLabel = date => moneyDate.format(new Date(date+'T12:00:00Z'));
const reportMonthLabel = month => monthDate.format(new Date(month+'-01T12:00:00Z'));
const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const entryGroupLabels = new Map(JOURNAL_ENTRY_GROUPS);
const padded = value => String(value).padStart(2,'0');

function bucket(value, bounds, labels) {
  const index = bounds.findIndex(bound => value < bound);
  const key = index < 0 ? bounds.length : index;
  return [key, labels[key]];
}

function dimensionOf(row, dimension, basis) {
  const {trade,day,entry,seconds} = row;
  switch (dimension) {
    case 'day': return [day, reportDayLabel(day)];
    case 'month': return [day.slice(0,7), reportMonthLabel(day.slice(0,7))];
    case 'weekday': {
      const weekday = new Date(day+'T12:00:00Z').getUTCDay();
      return [weekday,weekdays[weekday]];
    }
    case 'entry': {
      const hour = Number(entry.slice(11,13));
      return [hour,padded(hour)+':00'];
    }
    case 'duration': return bucket(seconds,[300,900,3600,14400,86400],['Under 5 min','5–15 min','15–60 min','1–4 hr','4–24 hr','24 hr or more']);
    case 'symbol': return [trade.symbol,trade.symbol];
    case 'instrument': return [trade.optionType,trade.optionType==='CALL'?'Calls':'Puts'];
    case 'premium': return bucket(trade.entryPrice,[.5,1,2,5],['Under $0.50','$0.50–<$1','$1–<$2','$2–<$5','$5 or more']);
    case 'quantity': return bucket(trade.quantity,[5,10,20,50],['1–4','5–9','10–19','20–49','50 or more']);
    case 'position': return bucket(trade.quantity*trade.entryPrice*trade.multiplier,[100,500,1000,5000],['Under $100','$100–<$500','$500–<$1,000','$1,000–<$5,000','$5,000 or more']);
    case 'risk': {
      if (trade.risk === null || row[basis] === null) return [6,'Unavailable'];
      return bucket(row[basis]/trade.risk,[-1,0,1,2],['Below −1R','−1R to <0R','0R to <1R','1R to <2R','2R or more']);
    }
    case 'strategy': {
      const {group} = journalEntryEvidence(trade);
      return [group,entryGroupLabels.get(group)];
    }
    default: throw new Error('Unknown report dimension.');
  }
}

export function groupReport(rows, dimension, basis) {
  const groups = new Map();
  for (const row of rows) {
    const [key,label] = dimensionOf(row, dimension, basis);
    if (!groups.has(key)) groups.set(key,{key,label,rows:[]});
    groups.get(key).rows.push(row);
  }
  const ordered = [...groups.values()].sort((left,right) => typeof left.key === 'number'
    ? left.key-right.key : String(left.key).localeCompare(String(right.key)));
  return ordered.map(group => ({...group,...summarizeReport(group.rows,basis)}));
}

export function reportSeries(groups, basis) {
  let cumulativeGross = 0, cumulativeFees = 0, peak = 0;
  // Each point aggregates source fees before rounding, including across buckets.
  return groups.map(group => {
    const gross = sum(group.rows.map(row => row.gross));
    cumulativeGross = roundMoney(cumulativeGross + gross);
    if (cumulativeFees !== null) cumulativeFees = group.missingFees ? null
      : cumulativeFees + sum(group.rows.map(row => row.trade.fees));
    const cumulative = basis === 'net' ? cumulativeFees === null ? null : roundMoney(cumulativeGross - roundMoney(cumulativeFees)) : cumulativeGross;
    if (cumulative !== null) peak = Math.max(peak,cumulative);
    return {...group,cumulative, drawdown:cumulative === null ? null : roundMoney(cumulative-peak)};
  });
}

export function previousReportRange(range) {
  if (!range.from || !range.to) return null;
  const length = Math.round((Date.parse(range.to)-Date.parse(range.from))/86400000)+1;
  return journalPeriodRange('custom','',{from:addDays(range.from,-length),to:addDays(range.from,-1)});
}

export function reportCalendarWeeks(month) {
  const start = new Date(month+'-01T12:00:00Z');
  const offset = start.getUTCDay();
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth()+1,0);
  const days = end.getUTCDate();
  return Array.from({length:Math.ceil((days+offset)/7)},(_,week) =>
    Array.from({length:7},(_,weekday) => {
      const day = week*7+weekday+1-offset;
      return day>0&&day<=days ? month+'-'+padded(day) : null;
    })
  );
}

export function filterComparisonGroup(rows, group, range) {
  const symbols = new Set(group.symbols), tags = new Set(group.tags);
  return rows.filter(({trade,day}) =>
    (!range?.from||day>=range.from)&&(!range?.to||day<=range.to)
    && (!symbols.size||symbols.has(trade.symbol))
    && (!tags.size||trade.tags.some(tag=>tags.has(tag)))
    && (!group.side||trade.position===group.side));
}

export function compareReportGroups(rows, groups, ranges, displayBasis) {
  const matching = groups.map((group,index)=>filterComparisonGroup(rows,group,ranges[index]));
  const basis = displayBasis==='auto'?(matching.some(set=>set.some(row=>row.net===null))?'gross':'net'):displayBasis;
  const filtered = matching.map((set,index)=>{
    const outcome = groups[index].outcome;
    if (!outcome) return {rows:set,unclassified:0};
    return {
      rows:set.filter(row=>row[basis]!==null&&Math.sign(row[basis])===Number(outcome)),
      unclassified:set.filter(row=>row[basis]===null).length,
    };
  });
  return {basis,groups:filtered};
}
