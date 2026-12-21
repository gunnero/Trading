// Premium dollar amounts have up to four decimals per share. Round in
// cents per standard contract before multiplying by the proposed quantity.
export function planTerms(input){
  const {side,entry,stop,target,quantity,fees}=input;
  if(!['long','short'].includes(side)||!Number.isSafeInteger(quantity)||quantity<1||quantity>10000||
    ![entry,stop,target,fees].every(n=>Number.isFinite(n)&&n>=0&&n<=100000)||
    !entry||![entry,stop,target].every(n=>+n.toFixed(4)===n)||+fees.toFixed(2)!==fees)return null;
  const sign=side==='long'?1:-1;
  const risk=sign*(Math.round(entry*10000)-Math.round(stop*10000));
  const gain=sign*(Math.round(target*10000)-Math.round(entry*10000));
  if(risk<=0||gain<=0)return null;
  return {side,entry,stop,target,quantity,fees,risk:quantity*(risk+Math.round(fees*100))/100,
    reward:quantity*(gain-Math.round(fees*100))/100};
}
