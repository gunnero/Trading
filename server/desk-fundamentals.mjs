import {formatPrice} from '../src/data/market.js';

function metricValue(metric) {
  const percent = ['percent','percent-points'].includes(metric.format);
  const value = formatPrice(metric.format === 'percent' ? metric.value * 100 : metric.value);
  return `${value}${percent?'%':''}${metric.currency?' '+metric.currency:''}`;
}

export function deskFundamentals(symbol, feed, day) {
  const item = feed?.data;
  const source = {id:'company-'+symbol.toLowerCase(),title:`${symbol} fundamentals`,route:'watchlist',source:'Yahoo Finance',
    href:item?.sourceUrl || null,asOf:feed?.fetchedAt || null,rows:[],limited:false,
    status:item ? feed.status==='ok'?'ok':'partial' : 'unavailable',
    message:feed?.message || (!item ? 'No company snapshot is available for this listing.' : null)};
  if (!item) return {source};

  const profile = item.profile || {};
  const groups = (item.groups || []).map(({title,ids}) => ({title,metrics:ids.map(id=>item.metrics?.[id])
    .filter(metric=>Number.isFinite(metric?.value))}));
  const {earnings={}} = item;
  const financials = {
    id:source.id,symbol,name:item.name,type:item.type,fund:item.fund,profile,currency:item.currency,
    financialCurrency:item.financialCurrency,quarter:item.quarter,snapshotAt:feed.fetchedAt,quoteObservedAt:item.quoteObservedAt,
    groups,annual:(item.annual || []).slice(-5),quarterly:(item.quarterly || []).slice(-8),
    earnings:{period:earnings.period,periodEnd:earnings.periodEnd,currency:earnings.currency,
      pastDates:(earnings.dates || []).filter(date=>date<day),upcomingDates:(earnings.dates || []).filter(date=>date>=day),
      estimated:earnings.estimated,epsEstimate:earnings.epsEstimate,revenueEstimate:earnings.revenueEstimate,
      series:(earnings.series || []).map(({basis,history})=>({basis,history:history.slice(-8)}))},
    exDividend:item.exDividend,dividendDate:item.dividendDate,
  };
  const reportLine = row => [['Revenue',row.revenue],['Net income',row.income]].filter(([,value])=>Number.isFinite(value))
    .map(([label,value])=>`${label} ${metricValue({value,currency:item.financialCurrency})}`).join(' · ');
  source.rows = [
    {title:item.name || symbol,detail:[profile.sector,profile.industry,profile.category,profile.description].filter(Boolean).join(' · ')},
    ...groups.map(({title,metrics})=>({title,detail:metrics.length ? metrics.map(metric =>
      `${metric.label} ${metricValue(metric)}${metric.asOf?' ('+metric.asOf+')':''}`).join('\n') : 'Unavailable from source.'})),
    ...financials.annual.map(row=>({title:`Annual · ${row.period}`,detail:reportLine(row)})),
    ...financials.quarterly.map(row=>({title:`Quarterly · ${row.period}`,detail:reportLine(row)})),
  ];
  const upcoming = financials.earnings.upcomingDates;
  if (upcoming.length) source.rows.push({title:'Upcoming earnings',
    detail:[upcoming.join(' / '),earnings.estimated===true?'Estimated date':null,
      Number.isFinite(earnings.epsEstimate)?`EPS estimate ${formatPrice(earnings.epsEstimate)}`:null,
      Number.isFinite(earnings.revenueEstimate)?`Revenue estimate ${metricValue({value:earnings.revenueEstimate,currency:earnings.currency})}`:null]
      .filter(Boolean).join(' · ')});
  for (const {basis,history} of financials.earnings.series) {
    source.rows.push(...history.map(item=>({title:`${item.period} EPS · ${basis}`,
      detail:[item.reported,Number.isFinite(item.actual)?`Reported EPS ${formatPrice(item.actual)}`:null,
        Number.isFinite(item.estimate)?`Consensus EPS ${formatPrice(item.estimate)}`:null].filter(Boolean).join(' · ')})));
  }
  return {source,financials};
}
