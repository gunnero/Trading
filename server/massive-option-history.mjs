const origin='https://api.massive.com';
const reference='/v3/reference/options/contracts';
const minute=60_000;
const purpose='massive-options';
const endpoint='/api/settings/massive-options';
const indexRoots={SPXW:'SPX',NDXP:'NDX',RUTW:'RUT',VIXW:'VIX'};
const messages={
  'archive-disconnected':'Connect Massive in Settings → Connections to load historical option candles.',
  'archive-auth':'Massive rejected the API key. Update it in Settings → Connections.',
  'archive-entitlement':'Massive did not grant access to this history. Check your Options plan and history coverage.',
  'archive-limit':'Massive’s request limit was reached. Try again in a minute.',
  'archive-empty':'Massive returned no traded option candles for these dates.',
  'archive-contract':'Massive could not verify the exact saved option contract.',
  'archive-ambiguous':'More than one Massive contract matches these details. The journal needs the exact option symbol.',
  'archive-unavailable':'Massive option history is temporarily unavailable.',
};
export const massiveMessage=reason=>messages[reason]||messages['archive-unavailable'];
const failure=(reason,status=502)=>Object.assign(new Error(massiveMessage(reason)),{reason,status});

function matchContract(data,{symbol,expiration,strike,right,multiplier},underlying){
  const optionDate=expiration.replaceAll('-','').slice(2);
  const strikeTicks=Math.round(strike*1000);
  if(Math.abs(strike*1000-strikeTicks)>1e-6||strikeTicks>99_999_999)return [];
  const suffix=optionDate+right+String(strikeTicks).padStart(8,'0');
  const matches=[];
  for(const row of data){
    const ticker=row?.ticker,normalized=row?.underlying_ticker?.replace(/^I:/,'');
    if(typeof ticker!=='string'||!/^O:[A-Z][A-Z0-9.]{0,11}\d{6}[CP]\d{8}$/.test(ticker)||!ticker.endsWith(suffix)||
      normalized!==underlying||row.expiration_date!==expiration||row.strike_price!==strike||
      row.shares_per_contract!==multiplier||row.additional_underlyings?.length||
      row.contract_type!==(right==='C'?'call':'put'))continue;
    if(indexRoots[symbol]&&ticker.slice(2,-suffix.length)!==symbol)continue;
    matches.push(ticker);
  }
  return [...new Set(matches)];
}

export function createMassiveOptions(account,{fetcher=fetch,now=Date.now}={}){
  const db=account.db;
  db.exec(`CREATE TABLE IF NOT EXISTS massive_options_connection (
    id INTEGER PRIMARY KEY CHECK(id=1), credential TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS massive_options_control (
    id INTEGER PRIMARY KEY CHECK(id=1), retry_at INTEGER NOT NULL
  ) STRICT;
  INSERT OR IGNORE INTO massive_options_control VALUES (1,0);`);
  const connection=db.prepare('SELECT credential FROM massive_options_connection WHERE id=1');
  const retryAt=db.prepare('SELECT retry_at FROM massive_options_control WHERE id=1');
  const backoff=db.prepare('UPDATE massive_options_control SET retry_at=? WHERE id=1');
  const configured=()=>!!connection.get();
  let calls=[],changing=false,revision=0;
  let observed={state:'configured'};
  function providerStatus(){return configured()?observed:{state:'disconnected'};}
  const resolved=new Map();

  async function request(path,params,key){
    const clock=now();
    calls=calls.filter(at=>clock-at<minute);
    if(calls.length>=5||retryAt.get().retry_at>clock)throw failure('archive-limit',429);
    calls.push(clock);
    const url=new URL(path,origin);
    url.search=new URLSearchParams(params).toString();
    const response=await fetcher(url.href,{
      headers:{Accept:'application/json',Authorization:'Bearer '+key},
      redirect:'error',signal:AbortSignal.timeout(8000),
    });
    if(response.status===429){
      const value=response.headers.get('retry-after')||'';
      const retry=/^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-clock;
      backoff.run(clock+Math.min(4*60*minute,Math.max(minute,Number.isFinite(retry)?retry:0)));
      await response.body?.cancel();
      throw failure('archive-limit',429);
    }
    if(!response.ok||!response.headers.get('content-type')?.includes('application/json')){
      await response.body?.cancel();
      if(response.status===401)throw failure('archive-auth',400);
      if(response.status===403)throw failure('archive-entitlement',400);
      if(response.status===404)throw failure('archive-contract',400);
      throw failure('archive-unavailable');
    }
    const reader=response.body.getReader(),chunks=[];
    let size=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>8_000_000){await reader.cancel();throw failure('archive-unavailable');}
      chunks.push(value);
    }
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!['OK','DELAYED'].includes(data?.status))throw failure('archive-unavailable');
    return data;
  }

  async function configure(key){
    if(typeof key!=='string'||!/^[A-Za-z0-9._-]{16,128}$/.test(key))
      throw Object.assign(new Error('Enter the full Massive API key.'),{status:400});
    if(changing)throw Object.assign(new Error('A Massive connection check is already running.'),{status:409});
    changing=true;
    try{
      const data=await request(reference,{underlying_ticker:'SPY',limit:'1'},key);
      if(!Array.isArray(data.results)||!data.results.length)throw failure('archive-entitlement',400);
      db.prepare('INSERT INTO massive_options_connection VALUES(1,?) ON CONFLICT(id) DO UPDATE SET credential=excluded.credential').run(account.encrypt(key,purpose));
      revision++;
      resolved.clear();
      // Reference access does not establish historical candle permissions.
      observed={state:'configured'};
      return {configured:true};
    }catch(error){throw error.reason?error:failure('archive-unavailable');}
    finally{changing=false;}
  }

  async function load(contract,asOf,from,to){
    const saved=connection.get();
    if(!saved)return {status:'archive-disconnected'};
    const generation=revision;
    try{
      const key=account.decrypt(saved.credential,purpose);
      const expiration=contract.expiration.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
      const underlying=indexRoots[contract.symbol]||contract.symbol;
      const resolution=JSON.stringify([contract,asOf]);
      let ticker=resolved.get(resolution);
      if(!ticker){
        const params={underlying_ticker:underlying,expiration_date:expiration,
          as_of:asOf,strike_price:String(contract.strike),contract_type:contract.right==='C'?'call':'put',limit:'1000'};
        const listing=await request(reference,params,key);
        if(listing.next_url)throw failure('archive-ambiguous',400);
        const tickers=matchContract(listing.results??[],{...contract,expiration},underlying);
        if(tickers.length!==1)throw failure(tickers.length?'archive-ambiguous':'archive-contract',400);
        if(revision!==generation)return {status:'archive-disconnected'};
        ticker=tickers[0];
        if(resolved.size>=512)resolved.delete(resolved.keys().next().value);
        resolved.set(resolution,ticker);
      }
      const data=await request(`/v2/aggs/ticker/${ticker}/range/1/minute/${from}/${to}`,
        {adjusted:'false',sort:'asc',limit:'50000'},key);
      if(data.ticker!==ticker||data.adjusted!==false||data.next_url||data.results?.length>=50_000||
        !Array.isArray(data.results??[])||(data.results??[]).length!==data.resultsCount)throw failure('archive-unavailable');
      const bars=(data.results??[]).map(row=>[row.t/1000,row.o,row.c,row.l,row.h,row.v]);
      if(revision!==generation)return {status:'archive-disconnected'};
      observed={state:bars.length?'observed':'no-data',lastSuccess:new Date(now()).toISOString()};
      return {status:bars.length?'ok':'archive-empty',bars};
    }catch(error){
      if(revision===generation)observed={...observed,lastFailure:new Date(now()).toISOString(),state:({
        'archive-auth':'denied','archive-entitlement':'denied','archive-limit':'limited',
        'archive-contract':'no-data','archive-ambiguous':'no-data'
      })[error.reason]||'failed'};
      return {status:error.reason||'archive-unavailable'};
    }
  }

  async function middleware(req,res,next){
    if(new URL(req.url,'http://localhost').pathname!==endpoint)return next();
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    try{
      if(req.method==='GET'){res.end(JSON.stringify({configured:configured()}));return;}
      if(req.method==='DELETE'){
        if(changing){res.statusCode=409;res.end(JSON.stringify({message:'Wait for the Massive connection check to finish.'}));return;}
        db.prepare('DELETE FROM massive_options_connection WHERE id=1').run();
        revision++;
        resolved.clear();
        res.end(JSON.stringify({configured:false}));
        return;
      }
      if(req.method!=='POST'){res.setHeader('Allow','GET, POST, DELETE');res.statusCode=405;res.end(JSON.stringify({message:'Method not supported.'}));return;}
      if(req.headers['content-type']?.split(';')[0]!=='application/json'||req.headers['x-opening-bell-client']!=='web'){
        res.statusCode=415;res.end(JSON.stringify({message:'Use a JSON app request.'}));return;
      }
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>4096){res.statusCode=413;res.end(JSON.stringify({message:'Request too large.'}));return;}
        chunks.push(chunk);
      }
      let input;
      try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}
      catch{res.statusCode=400;res.end(JSON.stringify({message:'Invalid request.'}));return;}
      res.end(JSON.stringify(await configure(input?.apiKey)));
    }catch(error){
      res.statusCode=error.status||500;
      res.end(JSON.stringify({message:error.status?error.message:massiveMessage('archive-unavailable')}));
    }
  }

  return {configured,load,middleware,providerStatus};
}
