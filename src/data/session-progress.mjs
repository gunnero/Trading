export function sessionProgress({today,now}){
  if(today.kind!=='session')return null;
  const start=Date.parse(today.pre),open=Date.parse(today.open),end=Date.parse(today.close);
  if(now<start)return null;
  const milestones=[
    ['Pre-market',start],['Opening range',open],['Midday',open+30*60000],
    ['Power hour',end-60*60000],[today.early?'Early close':'Close',end]
  ];
  const active=milestones.findLastIndex(([,at])=>at<=now);
  return {milestones,active,percent:Math.min(100,100*(now-start)/(end-start))};
}
