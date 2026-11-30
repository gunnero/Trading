import {journalDrawdown,tradeResult} from './journal.mjs';

export function journalScore(trades,stats){
  const {closed,missingFees,series,exits,net}=stats;
  const activeDays=series.length;
  const sample={closed,activeDays,smallSample:closed<20||activeDays<5};
  if(!closed)return {...sample,reason:'empty'};
  if(missingFees)return {...sample,reason:'fees'};

  let wins=0,losses=0,winning=0,losing=0;
  for(const trade of trades){
    const result=tradeResult(trade).net;
    if(result>0){wins++;winning+=result;}
    if(result<0){losses++;losing-=result;}
  }
  if(!wins||!losses)return {...sample,reason:'outcomes'};

  const winRate=100*wins/closed;
  const profitFactor=winning/losing;
  const payoff=(winning/wins)/(losing/losses);
  const consistency=100*series.filter(day=>day.net>0).length/activeDays;
  const drawdown=journalDrawdown(exits,'net').reduce((largest,point)=>Math.max(largest,-point.y),0);
  const recovery=drawdown>0?net/drawdown:null;
  const ratioScore=ratio=>100*ratio/(1+ratio);
  const metrics=[
    {label:'Trade win rate',axis:'Win rate',value:winRate,format:'percent',score:winRate},
    {label:'Profit factor',axis:'Profit factor',value:profitFactor,format:'ratio',score:ratioScore(profitFactor)},
    {label:'Average win / loss',axis:'Payoff',value:payoff,format:'ratio',score:ratioScore(payoff)},
    {label:'Recovery factor',axis:'Recovery',value:recovery,format:'ratio',score:recovery===null?(net>0?100:50):50+50*recovery/(1+Math.abs(recovery))},
    {label:'Maximum drawdown',axis:'Drawdown',value:drawdown,format:'money',score:100*Math.max(0,1-drawdown/losing)},
    {label:'Positive days',axis:'Positive days',value:consistency,format:'percent',score:consistency},
  ];
  return {...sample,metrics,score:Math.round(metrics.reduce((sum,metric)=>sum+metric.score,0)/metrics.length)};
}
