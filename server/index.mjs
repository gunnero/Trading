import {deskPush,pushConfig} from './desk-push.mjs';
import {providerStatus} from './provider-status.mjs';
import {marketInternals} from './market-internals.mjs';
import {ownerControls} from './owner-controls.mjs';
import {deskRecord} from './desk-record.mjs';
import {scanRules} from './scan-rules.mjs';
import {journalCharts} from './journal-charts.mjs';
import {serviceHealth} from './service-health.mjs';
import {gracefulServer} from './shutdown.mjs';
import {entryMonitor} from './entry-snapshots.mjs';
import {createOptionsChain} from './options-chain.mjs';
import {reviewEvidence} from './review-evidence.mjs';
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { stat, realpath } from 'node:fs/promises';
import { resolve, extname, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultMarketService, marketDataMiddleware, withIbkrMarket } from './market-data.mjs';
import {createEarningsService,earningsMiddleware} from './earnings.mjs';
import { companyMiddleware, defaultCompanyService } from './company-data.mjs';
import { feedMiddleware } from './feeds.mjs';
import { cachedFeedService } from './briefing-cache.mjs';
import { openWorkspaceStore, workspaceMiddleware } from './workspace.mjs';
import {openAuthStore,authMiddleware,authConfig} from './auth.mjs';
import {createSentimentConnection} from './sentiment-connection.mjs';
import {createNlbConnection} from './nlb-connection.mjs';
import {createIbkrJournal} from './ibkr-journal.mjs';
import {createIbkrMarketPreview} from './ibkr-market.mjs';
import {createOptionHistory} from './option-history.mjs';
import {createMassiveOptions} from './massive-option-history.mjs';
import {journalDraftsMiddleware} from './journal-drafts.mjs';
import {openTrading212Cfd} from './trading212-cfd.mjs';
import {createPortfolioService} from './portfolio.mjs';
import {createDeskAssistant} from './desk-assistant.mjs';
import {createDeskFilings} from './desk-filings.mjs';
const root=fileURLToPath(new URL('../dist/client/',import.meta.url));
if(!existsSync(resolve(root,'index.html')))throw new Error('Build the app before starting it: npm run build');
const clientBuild=readFileSync(resolve(root,'index.html'),'utf8').match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
const port=Number(process.env.OPENING_BELL_PORT || 4173);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('OPENING_BELL_PORT must be 1024–65535.');
const account=openAuthStore(),config=authConfig();
if(config.secure&&(!account.owner().password||!account.owner().totp)){account.close();throw Error('Activate the owner account and enable two-step verification locally before enabling public mode.');}
const auth=authMiddleware(account,{config});
const sentimentConnection=createSentimentConnection(account);
const store=openWorkspaceStore(),workspace=workspaceMiddleware(store);
const feedService=cachedFeedService({sentimentApi:sentimentConnection.get});
const earningsService=createEarningsService({cachePath:new URL('../.cache/earnings.json',import.meta.url).pathname,onError:(error,date)=>console.warn(`Earnings ${date}: ${error.message}`)});
const feeds=feedMiddleware(feedService),companies=companyMiddleware(),earnings=earningsMiddleware(earningsService);
const nlb=createNlbConnection(dirname(store.filename));
const ibkrMarket=createIbkrMarketPreview({watchText:()=>store.read().data.watchText});
const market=withIbkrMarket(defaultMarketService(),ibkrMarket);
const portfolios=createPortfolioService(account,dirname(store.filename),{background:process.env.NODE_ENV!=='test',workspace:()=>store.read().data});
const ibkrJournal=createIbkrJournal(account,{background:process.env.NODE_ENV!=='test'});
const massive=createMassiveOptions(account);
const options=createOptionHistory({
  db:account.db,massive,background:process.env.NODE_ENV!=='test',
  readTrades:journal=>journal==='ibkr'?ibkrJournal.optionTrades():(store.read().data.journal?.trades||[]),
});
const aiPolicy=deskRecord(account.db,'sharing-policy',{block:false});
const optionChain=createOptionsChain({policy:aiPolicy,db:account.db,readTrades:()=>ibkrJournal.optionTrades(),readRisk:ibkrJournal.optionSnapshot,reviewedTrades:()=>[...ibkrJournal.read().journal.trades,...(store.read().data.journal?.trades||[])],lastSync:()=>ibkrJournal.status().lastSuccess,watchText:()=>store.read().data.watchText});
const brokerTrades=()=>ibkrJournal.optionTrades();
const capture=reviewEvidence(account.db,store,brokerTrades);
const snapshots=process.env.NODE_ENV==='test'?null:entryMonitor({store,brokerTrades,market,capture});
const markets=marketDataMiddleware(market,{capture,readPrimaryChart:ibkrMarket.primaryChart});
const rules=scanRules(dirname(store.filename));
const chartJournal=journalCharts(dirname(store.filename));
const journalDrafts=journalDraftsMiddleware(dirname(store.filename));
const trading212Cfd=openTrading212Cfd(dirname(store.filename),{stockHistory:market.cfdStockHistory});
const controls=ownerControls(account,store,aiPolicy);
const assistant=createDeskAssistant({aiPolicy,archive:store.archive,workspace:()=>store.read().data,feeds:feedService,earnings:earningsService,market,company:defaultCompanyService(),
  filings:process.env.NODE_ENV==='test'?null:createDeskFilings(),monitorSetups:process.env.NODE_ENV!=='test',
  accounts:()=>portfolios.read().data.accounts,ibkrTrades:()=>ibkrJournal.read().journal.trades,cfdRead:trading212Cfd.read,transfers:()=>nlb.store.read().data.rows,
  orderFlow:ibkrMarket.orderFlow,readPrimaryChart:ibkrMarket.waitForPrimaryChart,db:account.db});
const mime={'.webmanifest':'application/manifest+json','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.woff':'font/woff','.woff2':'font/woff2','.png':'image/png'};
async function assets(req,res){
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD'});res.end();return;}
  let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);}catch{res.writeHead(400);res.end();return;}
  let file=resolve(root,`.${pathname==='/'?'/index.html':pathname}`);
  if(!file.startsWith(resolve(root)+sep)){res.writeHead(404);res.end();return;}
  let info;try{info=await stat(file);if(!info.isFile())throw new Error();}catch{
    if(extname(pathname)||!req.headers.accept?.includes('text/html')){res.writeHead(404);res.end();return;}
    file=resolve(root,'index.html');info=await stat(file);
  }
  if(!(await realpath(file)).startsWith(resolve(root)+sep)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Content-Length':info.size,'Cache-Control':file.includes(`${sep}assets${sep}`)?'public, max-age=31536000, immutable':'no-cache','X-Content-Type-Options':'nosniff'});
  if(req.method==='HEAD'){res.end();return;}
  const stream=createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);
}
const push=deskPush(account,{config:pushConfig(config.secure)});
const providers=providerStatus({portfolios,optionChain,massive,assistant,marketInternals});
const server=createServer();
const health=serviceHealth(dirname(store.filename));
server.on('request',health.observe);
const close=gracefulServer(server,async(req,res)=>{
    if(clientBuild&&req.url.startsWith('/api/'))res.setHeader('X-Desk-Build',clientBuild);
    const handlers=[health.middleware,controls,push.middleware,providers,marketInternals,optionChain.middleware,assistant,ibkrJournal.middleware,sentimentConnection.middleware,massive.middleware,workspace,chartJournal,nlb.middleware,portfolios.middleware,rules,journalDrafts,trading212Cfd.middleware,ibkrMarket.middleware,options.middleware,markets,companies,earnings,feeds,assets];
    const dispatch=index=>handlers[index](req,res,()=>dispatch(index+1));
    await auth(req,res,()=>dispatch(0));
},async()=>{
  push.close();
  snapshots?.close();
  optionChain.close();
  assistant.close();
  options.close();
  ibkrJournal.close();
  marketInternals.close();
  ibkrMarket.close();
  await nlb.close();
  portfolios.close();
  trading212Cfd.close();
  store.close();
  account.close();
});
server.requestTimeout=15000;server.headersTimeout=10000;
server.listen(port,'127.0.0.1',()=>console.log(`Trading Desk: http://127.0.0.1:${port} (saved workspace enabled)`));
process.on('SIGINT',close);process.on('SIGTERM',close);
