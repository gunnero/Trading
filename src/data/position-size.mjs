// Four decimals of premium per share become whole cents per standard contract.
export function positionSize({side,entry,stop,budget,fees}){
  function units(value,digits){
    const n=Number(value);
    if(value==null||String(value).trim()===''||!Number.isFinite(n)||n<0||n>1e8||+n.toFixed(digits)!==n)return NaN;
    return Math.round(n*10**digits);
  }
  const price=units(entry,4),exit=units(stop,4),cash=units(budget,2),cost=units(fees,2);
  const change=side==='long'?price-exit:side==='short'?exit-price:NaN;
  if(!(price>0&&cash>0&&change>0&&cost>=0))return null;
  const risk=change+cost,quantity=Math.floor(cash/risk);
  if(!Number.isSafeInteger(price*quantity))return null;
  return {quantity,perContract:risk/100,loss:quantity*risk/100,premium:quantity*price/100,unused:(cash-quantity*risk)/100};
}
