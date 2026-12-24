import {providerStatus} from './provider-status.mjs';
import {marketInternals} from './market-internals.mjs';
import {ownerControls} from './owner-controls.mjs';
import {deskRecord} from './desk-record.mjs';
import {scanRules} from './scan-rules.mjs';
import {journalCharts} from './journal-charts.mjs';
import {entryMonitor} from './entry-snapshots.mjs';
import {createOptionsChain} from './options-chain.mjs';
import {reviewEvidence} from './review-evidence.mjs';
import { defaultMarketService, marketDataMiddleware, withIbkrMarket } from './market-data.mjs';
import {defaultCompanyService,companyMiddleware} from './company-data.mjs';
import {createEarningsService,earningsMiddleware} from './earnings.mjs';
import { feedMiddleware } from './feeds.mjs';
import { cachedFeedService } from './briefing-cache.mjs';
import { openWorkspaceStore, workspaceMiddleware } from './workspace.mjs';
import {openAuthStore,authMiddleware,authConfig} from './auth.mjs';
import {createSentimentConnection} from './sentiment-connection.mjs';
import {dirname} from 'node:path';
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
export function marketFeeds() {
  function attach(server){
    if(authConfig().secure)throw Error('Use the built standalone server for public mode; Vite is local development only.');
    const account=globalThis[Symbol.for('opening-bell.auth-store')] ||= openAuthStore();
    server.middlewares.use(authMiddleware(account,{development:true}));
    const sentiment=globalThis[Symbol.for('opening-bell.sentiment-connection')] ||= createSentimentConnection(account);
    server.middlewares.use(sentiment.middleware);
    const feedKey=Symbol.for('opening-bell.feed-service');
    const storeKey=Symbol.for('opening-bell.workspace-store');
    const service=globalThis[feedKey] ||= cachedFeedService({sentimentApi:sentiment.get});
    const store=globalThis[storeKey] ||= openWorkspaceStore();
    const earnings=globalThis[Symbol.for('opening-bell.earnings-service')] ||= createEarningsService({cachePath:new URL('../.cache/earnings.json',import.meta.url).pathname});
    const ibkrMarket=createIbkrMarketPreview({watchText:()=>store.read().data.watchText});
    const market=withIbkrMarket(defaultMarketService(),ibkrMarket);
    const aiPolicy=deskRecord(account.db,'sharing-policy',{block:false});
    server.middlewares.use(ownerControls(account,store,aiPolicy));
    server.middlewares.use(workspaceMiddleware(store));
    const nlb=globalThis[Symbol.for('opening-bell.nlb-connection')] ||= createNlbConnection(dirname(store.filename));
    server.middlewares.use(journalCharts(dirname(store.filename)));
    server.middlewares.use(nlb.middleware);
    const portfolios=globalThis[Symbol.for('opening-bell.portfolios')] ||= createPortfolioService(account,dirname(store.filename),{background:process.env.NODE_ENV!=='test',workspace:()=>store.read().data});
    server.middlewares.use(portfolios.middleware);
    const ibkr=globalThis[Symbol.for('opening-bell.ibkr-journal')] ||= createIbkrJournal(account,{background:process.env.NODE_ENV!=='test'});
    server.middlewares.use(ibkr.middleware);
    server.middlewares.use(scanRules(dirname(store.filename)));
    server.middlewares.use(journalDraftsMiddleware(dirname(store.filename)));
    const cfd=openTrading212Cfd(dirname(store.filename),{stockHistory:market.cfdStockHistory});
    const assistant=createDeskAssistant({aiPolicy,archive:store.archive,workspace:()=>store.read().data,feeds:service,earnings,market,company:defaultCompanyService(),
      filings:process.env.NODE_ENV==='test'?null:createDeskFilings(),monitorSetups:process.env.NODE_ENV!=='test',
      accounts:()=>portfolios.read().data.accounts,ibkrTrades:()=>ibkr.read().journal.trades,cfdRead:cfd.read,transfers:()=>nlb.store.read().data.rows,
      orderFlow:ibkrMarket.orderFlow,readPrimaryChart:ibkrMarket.waitForPrimaryChart,db:account.db});
    server.middlewares.use(assistant);
    server.httpServer?.once('close',assistant.close);
    server.middlewares.use(cfd.middleware);
    server.httpServer?.once('close',cfd.close);
    server.httpServer?.once('close',ibkrMarket.close);
    server.middlewares.use(ibkrMarket.middleware);
    const massive=createMassiveOptions(account);
    server.middlewares.use(massive.middleware);
    const options=createOptionHistory({
      db:account.db,massive,
      readTrades:journal=>journal==='ibkr'?ibkr.optionTrades():(store.read().data.journal?.trades||[]),
    });
    const optionChain=createOptionsChain({policy:aiPolicy,db:account.db,readTrades:()=>ibkr.optionTrades(),readRisk:ibkr.optionSnapshot,reviewedTrades:()=>[...ibkr.read().journal.trades,...(store.read().data.journal?.trades||[])],lastSync:()=>ibkr.status().lastSuccess,watchText:()=>store.read().data.watchText});
    server.middlewares.use(marketInternals);
    server.httpServer?.once('close',marketInternals.close);
    server.middlewares.use(providerStatus({portfolios,optionChain,massive,assistant,marketInternals}));
    server.middlewares.use(optionChain.middleware);
    server.httpServer?.once('close',optionChain.close);
    server.middlewares.use(options.middleware);
    const brokerTrades=()=>ibkr.optionTrades();
    const capture=reviewEvidence(account.db,store,brokerTrades);
    const snapshots=process.env.NODE_ENV!=='test'&&entryMonitor({store,brokerTrades,market,capture});
    if(snapshots)server.httpServer?.once('close',snapshots.close);
    server.middlewares.use(marketDataMiddleware(market,{capture,readPrimaryChart:ibkrMarket.primaryChart}));
    server.middlewares.use(companyMiddleware(defaultCompanyService()));
    server.middlewares.use(earningsMiddleware(earnings));
    server.middlewares.use(feedMiddleware(service));
  }
  return {name:'opening-bell-api',configureServer:attach,configurePreviewServer:attach};
}
