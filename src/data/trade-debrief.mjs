import {contractReading,sameContract} from './desk-contract.mjs';

// A discussion link is optional. Verify the original identity and time even
// though the server already matches plans to executions by IBKR contract ID.
export function tradeDebrief(trade,plan,chat){
  const ref=plan?.discussion;
  if(!ref||ref.id!==chat?.id||!trade?.exitAt||!Number.isFinite(trade.exitPrice)||
    trade.multiplier!==100||trade.position!==plan.side||trade.symbol!==plan.symbol||
    trade.expiration!==plan.expiry||trade.strike!==plan.strike||trade.optionType!==(plan.right==='C'?'CALL':'PUT'))return null;
  const turn=chat.turns?.[ref.index],shot=turn?.data?.trackedContract;
  const asked=Date.parse(turn?.data?.generatedAt),entered=Date.parse(trade.entryAt);
  if(!sameContract(plan,shot)||!(asked<=plan.created&&plan.created<entered&&entered<=Date.parse(trade.exitAt)))return null;
  const sign=trade.position==='short'?-1:1;
  const entryCost=sign*(trade.entryPrice-plan.entry)*trade.quantity*trade.multiplier;
  const gross=sign*(trade.exitPrice-trade.entryPrice)*trade.quantity*trade.multiplier;
  const exit=sign*(trade.exitPrice-plan.target)>=0?'At or beyond the planned target':
    sign*(trade.exitPrice-plan.stop)<=0?'At or beyond the planned stop':'Between the planned stop and target';
  const reply=turn.data.answer?.text||turn.data.sources?.find(s=>s.id!=='contract'&&s.message)?.message;
  return {asked,question:turn.question,reply,entryCost,gross,exit,mid:contractReading(shot)?.['Premium mid'],captured:shot.at};
}
