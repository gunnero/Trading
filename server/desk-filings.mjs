import {validDay} from '../src/data/calendar.mjs';

const secTicker = ticker => ticker.toUpperCase().replaceAll('.','-');
const annual = new Set(['10-K','20-F','40-F']);
const quarterly = new Set(['10-Q']);
const current = new Set(['8-K','6-K']);
const indexUrl = 'https://www.sec.gov/files/company_tickers.json';

function issuerIndex(data) {
  const matches = new Map();
  for (const item of Object.values(data || {})) {
    if (typeof item?.ticker !== 'string' || !Number.isSafeInteger(item.cik_str) || item.cik_str <= 0) continue;
    const symbol = secTicker(item.ticker);
    if (!matches.has(symbol)) matches.set(symbol,item.cik_str);
    else if (matches.get(symbol)!==item.cik_str) matches.set(symbol,null);
  }
  if (!matches.size) throw Error('SEC issuer directory was empty.');
  return matches;
}

export function secFilingLinks(payload, cik, ticker, day) {
  if (Number(payload?.cik)!==cik || !payload.tickers?.some(item=>typeof item==='string'&&secTicker(item)===secTicker(ticker))) {
    throw Error('SEC filing identity does not match this ticker.');
  }
  const recent = payload.filings?.recent;
  if (!Array.isArray(recent?.form)) throw Error('SEC filings were unavailable.');
  const filings = recent.form.flatMap((form,index)=>{
    const type=typeof form==='string'?form.replace(/\/A$/,''):'';
    const kind=annual.has(type)?'Annual report':quarterly.has(type)?'Quarterly report':current.has(type)?'Current report':null;
    const filed=recent.filingDate?.[index],period=recent.reportDate?.[index],accession=recent.accessionNumber?.[index];
    const document=recent.primaryDocument?.[index];
    if (!kind || !validDay(filed) || filed>day || !/^\d{10}-\d{2}-\d{6}$/.test(accession || '') ||
        !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,190}\.html?$/.test(document || '')) return [];
    return [{title:`${kind} · ${form}`,filed,period:validDay(period)&&period<=filed?period:null,kind,amendment:form.endsWith('/A'),
      href:`https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replaceAll('-','')}/${document}`}];
  }).sort((a,b)=>b.filed.localeCompare(a.filed));
  return ['Annual report','Quarterly report','Current report'].flatMap(kind=>{
    const matches=filings.filter(filing=>filing.kind===kind);
    if (kind==='Current report') return matches.slice(0,2);
    const original=matches.find(filing=>!filing.amendment);
    if (!original) return matches.slice(0,1);
    const amended=original.period&&matches.find(filing=>filing.amendment && filing.period===original.period && filing.filed>=original.filed);
    return amended?[original,amended]:[original];
  });
}

export function createDeskFilings({fetcher=fetch,now=Date.now,userAgent='Trading Desk (https://desk.aleksandardimovski.me)'}={}) {
  const cache=new Map(),pending=new Map();
  let nextRequest=0, blockedUntil=0;
  async function request(url,limit) {
    if (now()<blockedUntil) throw Error('SEC feed is temporarily paused.');
    const wait=Math.max(0,nextRequest-now());
    if (wait>=1000) throw Error('SEC feed is busy.');
    nextRequest=now()+wait+250;
    if (wait) await new Promise(resolve=>setTimeout(resolve,wait));
    if (now()<blockedUntil) throw Error('SEC feed is temporarily paused.');
    const response=await fetcher(url,{redirect:'error',headers:{'User-Agent':userAgent,Accept:'application/json'},
      signal:AbortSignal.timeout(6500)});
    if (!response.ok) {
      if ([403,429].includes(response.status)) {
        const retry=response.headers.get('retry-after'), value=retry && Number(retry);
        const until=Number.isFinite(value)?now()+value*1000:Date.parse(retry || '');
        blockedUntil=Math.max(now()+900000,Math.min(now()+86400000,until || 0));
      }
      await response.body?.cancel();
      throw Error('SEC feed is unavailable.');
    }
    const reader=response.body.getReader(),parts=[];
    let length=0;
    try {
      for (;;) {
        const {done,value}=await reader.read();
        if (done) return JSON.parse(Buffer.concat(parts).toString('utf8'));
        length+=value.byteLength;
        if (length>limit) throw Error('SEC feed exceeded the response limit.');
        parts.push(value);
      }
    } finally {await reader.cancel().catch(()=>{});}
  }
  async function cached(key,ttl,load) {
    const stored=cache.get(key);
    const age=now()-(stored?.savedAt ?? 0);
    if (stored && age<ttl) return {...stored,stale:false};
    if (!pending.has(key)) {
      const job=(async()=>{
        try {
          const data=await load(), item={data,savedAt:now(),stale:false};
          cache.set(key,item);
          if (cache.size>101) cache.delete([...cache.keys()].find(id=>id!=='index'));
          return item;
        } catch {
          return stored && age<7*86400000 ? {...stored,stale:true} : null;
        }
      })().finally(()=>pending.delete(key));
      pending.set(key,job);
    }
    return pending.get(key);
  }
  return {async get(ticker,day) {
    if (typeof ticker!=='string' || !/^[A-Z][A-Z0-9.]{0,9}$/.test(ticker) || !validDay(day)) return {status:'unavailable',rows:[]};
    const index=await cached('index',86400000,async()=>issuerIndex(await request(indexUrl,2_000_000)));
    const cik=index?.data.get(secTicker(ticker));
    if (!cik) return {status:'unavailable',rows:[],message:index?'No verified public issuer matched this listing.':'SEC feed is unavailable.'};
    const identifier=String(cik).padStart(10,'0');
    const data=await cached(identifier,3600000,()=>request(`https://data.sec.gov/submissions/CIK${identifier}.json`,4_000_000));
    if (!data) return {status:'unavailable',rows:[]};
    try {
      const rows=secFilingLinks(data.data,cik,ticker,day).map(({title,href,filed,period,kind,amendment})=>
        ({title,href,period,kind,amendment,detail:[`Filed ${filed}`,period&&`Reporting period ended ${period}`].filter(Boolean).join(' · ')}));
      return {status:data.stale||index.stale?'partial':'ok',rows,asOf:new Date(data.savedAt).toISOString(),
        message:rows.length?null:'No supported reports were available for this listing.'};
    } catch {return {status:'unavailable',rows:[]};}
  }};
}
