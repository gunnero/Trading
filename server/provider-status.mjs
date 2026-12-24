// A passive, authenticated view of recent responses. This must never start a
// sync, exercise a credential, spend AI quota, or open the bank ledger.
const validTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
function trading212(portfolios){
  const live=portfolios.read().data.accounts.filter(a=>a.platform==='Trading 212'&&a.connected);
  const times=live.map(a=>validTime(a.lastSuccess)).filter(Boolean);
  const lastFailure=live.filter(a=>a.error).map(a=>validTime(a.lastAttempt)).filter(Boolean).sort().at(-1);
  return {
    lastFailure,
    state:!live.length?'disconnected':live.some(a=>a.error)?'failed':
      times.length===live.length?'observed':'configured',
    lastSuccess:times.sort().at(-1)||null
  };
}

export function providerStatus({portfolios,optionChain,massive,assistant,marketInternals}){
  const checks={
    trading212:()=>trading212(portfolios),
    whales:optionChain.flowStatus,
    massive:massive.providerStatus,
    openai:assistant.providerStatus
  };
  return (req,res,next)=>{
    if(req.url!=='/api/provider-status')return next();
    res.setHeader('Content-Type','application/json');
    res.setHeader('Cache-Control','private, no-store');
    if(!req.auth?.session){res.statusCode=401;return res.end('{}');}
    if(req.method!=='GET'){res.statusCode=405;res.setHeader('Allow','GET');return res.end('{}');}
    const result={};
    for(const [name,read] of Object.entries(checks)){
      try{
        const {state,lastSuccess,lastFailure}=read();
        if(!['disconnected','blocked','configured','observed','denied','limited','failed','no-data'].includes(state))throw Error();
        result[name]={state,lastSuccess:validTime(lastSuccess)};
        if(validTime(lastFailure))result[name].lastFailure=validTime(lastFailure);
      }catch{result[name]={state:'unknown',lastSuccess:null};}
    }
    if(marketInternals)result.exchanges=marketInternals.observedAccess();
    return res.end(JSON.stringify(result));
  };
}
