const valid=Number.isFinite;
const sum=values=>values.every(valid)?values.reduce((a,b)=>a+b,0):null;
export function accountGaps(s){
  const holdings=sum(s.holdings.map(h=>h.value));
  const invested=valid(holdings)&&valid(s.investmentsValue)?s.investmentsValue-holdings:null;
  const value=[s.accountValue,s.investmentsValue,s.cash].every(valid)?s.accountValue-s.investmentsValue-s.cash:null;
  return {invested,value};
}
export function accountShock(snapshot,{market,fx,ticker,transfer}){
  if(![market,fx,transfer,snapshot?.accountValue].every(valid)||market< -100||fx< -100||market>1000||fx>1000)return null;
  const rows=snapshot.holdings;
  const selected=rows.find(h=>h.ticker===ticker);
  if(!rows.every(h=>valid(h.value))||transfer!==0&&(!selected||!valid(snapshot.availableCash)||transfer>snapshot.availableCash||transfer< -selected.value))return null;
  const gap=accountGaps(snapshot);
  if(gap.invested==null||Math.abs(gap.invested)>.01||gap.value==null||Math.abs(gap.value)>.01)return null;
  const projected=rows.map(h=>{
    const before=h.value+(h===selected?transfer:0);
    const after=before*(1+market/100)*(h.instrumentCurrency===snapshot.currency?1:1+fx/100);
    return {ticker:h.ticker,before,after,delta:after-before};
  });
  const change=sum(projected.map(h=>h.delta));
  return {projected,change,value:snapshot.accountValue+change};
}
export function ownerBalances(accounts){
  const groups=new Map();
  for(const a of accounts){
    const s=a.snapshot;
    if(a.environment==='demo'||!s)continue;
    const key=JSON.stringify([a.personId,s.currency]);
    if(!groups.has(key))groups.set(key,{key,person:a.personId,currency:s.currency,values:[],cash:[],dates:new Set()});
    const group=groups.get(key);
    group.values.push(s.accountValue);group.cash.push(s.cash);group.dates.add(s.observedAt||s.fetchedAt||null);
  }
  return [...groups.values()].map(g=>({...g,value:sum(g.values),cash:sum(g.cash)}));
}
export function sharedHoldings(accounts){
  const holdings=new Map();
  for(const account of accounts){
    if(account.environment==='demo')continue;
    for(const h of account.snapshot?.holdings||[]){
      if(!h.isin||!(h.quantity>0))continue;
      const key=h.isin.toUpperCase();
      if(!holdings.has(key))holdings.set(key,{isin:key,name:h.name,accounts:new Set()});
      holdings.get(key).accounts.add(account.id);
    }
  }
  return [...holdings.values()].filter(h=>h.accounts.size>1);
}
