import {historicalPatterns} from './desk-reasoning.mjs';
import {defaultRules} from '../src/data/scan-rules.mjs';
import {personalCoach} from '../src/data/personal-coach.mjs';
import {compareStrategies,executionStats,strategyStats} from '../src/data/strategy-stats.mjs';
import {journalCoach} from '../src/data/journal-coach.mjs';
import {addDays, eventDay, marketDay, validDay, weekRange} from '../src/data/calendar.mjs';
import {marketSession} from '../src/data/market-session.mjs';
import {createDisplayTime} from '../src/data/display-time.mjs';
import {earningsMatches, reportWindow} from '../src/data/earnings.mjs';
import {formatPrice, locate, parseLevels, zoneName} from '../src/data/market.js';
import {readWatchlist} from '../src/data/watchlist.mjs';
import {JOURNAL_TAGS, journalDay, journalStats} from '../src/data/journal.mjs';
import {journalBroker} from '../src/data/journal-brokers.mjs';
import {SESSION_NOTE_FIELDS} from '../src/data/session-review.mjs';
import {chartableEntry, isEquityKey, stockEntry} from '../src/data/instruments.mjs';
import {portfolioListing} from '../src/data/portfolio-listings.mjs';
import {applyZoneRoles, LEVEL_FRAMES} from '../src/data/zone-roles.mjs';
import {chartEvidence, deskListing, deskSetups, draftFrames, marketContextSymbols} from './desk-market.mjs';
import {quoteKey, quotePrice} from '../src/data/quotes.mjs';
import {chartQuestion, defaultDeskChart, deskChart, preferredDeskFrame, requestedChartFrames} from './desk-chart.mjs';
import {LEVEL_LISTINGS} from '../src/data/level-listings.mjs';
import {FRAMES} from './market-data.mjs';
import {deskFundamentals} from './desk-fundamentals.mjs';

const marketNews = 'SPY,QQQ,IWM,DIA';
const mainSymbols = ['SPY', 'QQQ'];
const reviewFrames = ['W','D','4h','1h'];
const bounded = (value, limit = 240) => typeof value === 'string' ? value.slice(0, limit) : '';
const similarQuestion=/\b(?:similar (?:historical |past |recorded )?(?:setups?|patterns?|retests?)|historical (?:matches|setups?)|setups? like (?:this|that))\b/i;
const dateScope = /\b(?:today|tomorrow|yesterday|(?:this|next|last|current) week|\d{4}-\d{2}-\d{2})\b/;
const otherScope = /\b(?:vanquish|ibkr|trading\s*212|cfd|15min|30min|15m|30m|1h|4h|daily|weekly)\b/g;

function result(id, title, route, feed, rows, {empty, limited = false} = {}) {
  return {
    id, title, route, source: feed.source?.name || title, href: feed.source?.url || null,
    status: feed.status === 'ok' && !feed.data?.partialCoverage ? 'ok' : feed.data ? 'partial' : 'unavailable',
    asOf: feed.fetchedAt || null, message: bounded(feed.message) || (!rows.length ? empty || null : null),
    rows, limited,
  };
}

async function read(work) {
  try { return await work(); }
  catch { return {status: 'unavailable', data: null, message: 'This source is temporarily unavailable.'}; }
}

function identify(question, watchlist, sheet, journal) {
  question = question.replace(/\b(?:U\.?S\.?\s*)?(2|10)[ -]?(?:year(?: yield)?|Y)\b/gi, (_, term) => `US${term}Y`).replace(/\bTesla\b/gi,'TSLA');
  const q = question.toLowerCase();
  const symbols = [...new Set([...mainSymbols, ...marketContextSymbols, ...Object.keys(LEVEL_LISTINGS), ...Object.keys(sheet.instruments), ...watchlist.map(item => item.symbol), ...journal.map(item => item.symbol)])];
  const mentions = new Set(question.toUpperCase().match(/[A-Z][A-Z0-9.]*[A-Z0-9]|[A-Z]/g) || []);
  const explicit = new Set(question.match(/\$[A-Z][A-Z0-9.]*|\b[A-Z]{2,}[A-Z0-9.]*/g)?.map(v => v.replace(/^\$/, '').replace(/\.$/, '')) || []);
  const named = symbols.filter(symbol => explicit.has(symbol) || (symbol.length > 2 || marketContextSymbols.includes(symbol)) && mentions.has(symbol) && !['ALL', 'ARE', 'FOR', 'GAP', 'HAS', 'NOW', 'OUT', 'THE', 'WAS', 'YOU'].includes(symbol)).slice(0, 4);
  const tag = JOURNAL_TAGS.find(item => q.includes(item.toLowerCase())) || null;
  const specified = [...question.matchAll(/(?:\$|\b(?:NASDAQ|NYSE|AMEX|NYSEARCA|CBOE):|\b(?:ticker|symbol)\s+)([a-z][a-z0-9.]{0,11})\b/gi)]
    .map(match => match[1].toUpperCase());
  const shortRequest = /^(?:(?:analy[sz]e|review|research|what about|tell me about|what do you think about)\s+)?(?:\$|(?:NASDAQ|NYSE|AMEX|NYSEARCA|CBOE):)?([a-z][a-z0-9.]{0,9}?)[.!?]?$/i.exec(question.trim())?.[1];
  const directTicker = shortRequest && (symbols.includes(shortRequest.toUpperCase()) ||
    shortRequest===shortRequest.toUpperCase() && !['OK','YES','NO','WHY','HELP','THANKS','TODAY','NEWS','HOT','BRIEFING','CHART','CHARTS','EARNINGS','LEVELS','QUOTES'].includes(shortRequest) ||
    /^\s*(?:analy[sz]e|review|research)\s+/i.test(question)) ? shortRequest.toUpperCase() : null;
  const focusedTicker = /\b(?:fundamentals?|financials?|valuation|quote|charts?) (?:for|of|on) ([A-Z][A-Z0-9.]{0,9})\b/.exec(question)?.[1]
    || /\b([A-Z][A-Z0-9.]{1,9}) (?:fundamentals?|financials?|valuation|quote|chart)\b/.exec(question)?.[1];
  const matched = [...new Set([...specified, ...(directTicker?[directTicker]:[]), ...named, ...(!named.length&&focusedTicker?[focusedTicker]:[])])].slice(0, 4);
  const order=[...mentions];
  matched.sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  const companyQuestion = /\b(company|fundamentals?|valuation|dividend|financials?|balance sheet|revenue)\b/;
  const fullReview = matched.length>0 && (directTicker || /\b(?:full|complete|comprehensive) (?:stock |symbol )?(?:analysis|review|report)\b/.test(q) ||
    companyQuestion.test(q) && chartQuestion.test(q));
  let topic = 'general';
  if (similarQuestion.test(q)) topic='strategy';
  else if (/\b(paper (trading|orders?|trades?|results?|performance|simulation)|skipped (setups?|signals?)|strategy (results|analytics|history|performance|coach)|setup (outcomes?|history|performance|stats|analytics)|coach me|my mistakes|early entries|rule adherence)\b/.test(q)) topic='strategy';
  else if (/\b(session review|review notes|session notes)\b/.test(q)) topic = 'reviews';
  else if (tag || /\b(journal|my trades?|executions|fills|p&l|pnl|cfd|win rate)\b|\b(show|list|review|find)\b.*\btrades\b/.test(q)) topic = 'journal';
  else if (!fullReview && /\b(earnings|reporting|eps)\b/.test(q)) topic = 'earnings';
  else if (/\b(holdings?|portfolio|positions?|stocks? (i|we) own|cash balance)\b/.test(q)) topic = 'portfolio';
  else if (/\b(transfers?|deposits?|withdrawals?|trading net)\b/.test(q)) topic = 'transfers';
  else if (/\b(plans?|draft trades?)\b/.test(q) && !/\b(apply|setup|level)\b/.test(q)) topic = 'plans';
  else if (/\b(drawings?|annotations?|chart notes?)\b/.test(q)) topic = 'drawings';
  else if (fullReview) topic = 'symbol-review';
  else if (/\b(make|draft|generate|build|propose|create|mark|draw|derive|calculate|find new)\b.*\b(levels?|zones?)\b/.test(q)) topic = 'level-draft';
  else if (/\b(hot|setups?|trade ideas?|should i trade|what (can|would) (i|you) trade|break(?:out)? (and|&) retest)\b/.test(q)) topic = 'setups';
  else if (/\b(playbook|strateg(?:y|ies)|lessons?|rules)\b/.test(q)) topic = 'playbook';
  else if (companyQuestion.test(q)) topic = 'company';
  else if (/\b(order flow|time and sales|bid(?:\/ask)?)\b/.test(q)) topic = 'orderflow';
  else if (/\b(watchlist|watch list)\b/.test(q) && !/\b(news|headlines?)\b/.test(q)) topic = 'watchlist';
  else if (/\b(news|headlines?)\b/.test(q)) topic = 'news';
  else if (/\b(levels?|zones?|supply|demand|gap)\b/.test(q)) topic = 'levels';
  else if (chartQuestion.test(q) || named.length && (requestedChartFrames(q).length || /\b(right now|what do you see|how (?:is|are) .* (?:looking|doing))\b/.test(q))) topic = 'chart';
  else if (/\b(fear|greed|sentiment)\b/.test(q)) topic = 'sentiment';
  else if (/\b(calendar|economic|cpi|jobs|inflation|fed|release|events?|market hours|market open|market close)\b/.test(q)) topic = 'events';
  else if (/\b(prices?|quotes?|trading at|market context|futures|yields?)\b/.test(q)) topic = 'quotes';
  else if (/\b(brief|briefing|session|today)\b/.test(q)) topic = 'briefing';
  return {topic, symbols:matched, tag, q};
}

function scopeDay(day, q, {defaultWeek = false, includeElapsed = false} = {}) {
  if (/\btomorrow\b/.test(q)) return {from: addDays(day, 1), to: addDays(day, 1)};
  if (/\byesterday\b/.test(q)) return {from: addDays(day, -1), to: addDays(day, -1)};
  const iso = q.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  if (validDay(iso)) return {from: iso, to: iso};
  if (/\bnext week\b/.test(q)) return weekRange(addDays(day, 7));
  if (/\blast week\b/.test(q)) return weekRange(addDays(day, -7));
  if (includeElapsed && /\b(this|current) week\b/.test(q)) return weekRange(day);
  if (/\b(this|current) week\b/.test(q) || defaultWeek && !/\btoday\b/.test(q)) return {from: day, to: weekRange(day).to};
  return {from: day, to: day};
}

export function createDeskContext({workspace, strategy, feeds, earnings, market, company, filings, accounts = () => [], ibkrTrades = () => [], cfdRead, transfers, orderFlow, readPrimaryChart, lessons = () => [], ruleVersions = async () => [], now = Date.now}) {
  return async function context(question = '', {previous, lessonId, chartView, attachedSymbol} = {}) {
    const data = workspace();
    const at = now(), day = marketDay(at), display = createDisplayTime(data.displayTime);
    const session = marketSession(at);
    const schedule = session.today.kind === 'session'
      ? `Regular session ${display.clockRange(session.today.open, session.today.close)} ${display.zoneLabel}${session.today.early ? ' · early close' : ''}.`
      : session.detail + '.';
    const sheet = parseLevels(data.levelText, data.levelSourceDates);
    const watchlist = readWatchlist(data.watchText);
    const journal = data.journal?.trades || [];
    // "What about now?" requests a refresh. Keep explicit ticker syntax ($NOW, NYSE:NOW).
    const refresh=previous&&/^(?:(?:what|how) about |(?:what|and) )?now[.!?]*$/i.test(question.trim());
    const intent = refresh?{topic:'general',q:question.toLowerCase(),symbols:[]}:identify(question, watchlist, sheet, journal);
    const followUp = previous && (refresh || previous.resolved || /^(and\b|what about\b|why\b|how about\b|same\b|show (them|those)\b|compare (them|those)\b|what now\b|any change\b|refresh\b)/i.test(question) || /\b(those|these|same|them|it|that one|that chart|that setup)\b/i.test(question));
    const topic = followUp && intent.topic === 'general' ? previous.topic : intent.topic;
    const tag = intent.tag || (followUp ? previous.tag : null);
    const q = followUp ? [intent.q, !dateScope.test(intent.q) && previous.dateScope, previous.otherScope].filter(Boolean).join(' ') : intent.q;
    const group = !question ? 'briefing' : topic;
    const all = group === 'briefing' || group === 'general';
    const holdings = /\b(holdings?|portfolio|positions?|stocks? (i|we) own)\b/.test(q);
    const ambiguous=followUp&&!intent.symbols.length&&previous.symbols?.length>1&&/\b(it|that one|that chart|that setup)\b/i.test(question);
    const similar=similarQuestion.test(intent.q);
    const localOnly = !!ambiguous || ['strategy','journal', 'portfolio', 'transfers', 'plans', 'drawings', 'reviews'].includes(group) || holdings ||
      /\b(journal|p&l|password|credentials?|api key|broker token|cash balance|account balance|bank statements?|deposits?|withdrawals?)\b/.test(q) || !!(followUp && previous.localOnly);
    const directFrames = requestedChartFrames(intent.q);
    const currentChart = defaultDeskChart(data,chartView);
    const currentSymbol = currentChart.key.split(':').at(-1);
    const isCurrentChart = /\b(?:this|my(?: current)?|current) chart\b/.test(intent.q);
    const review = group==='symbol-review';
    const draftRequest = group==='level-draft';
    const usePastChart = !isCurrentChart && ['symbol-review','chart','company','quotes','levels','level-draft','setups'].includes(previous?.topic) && !previous.localOnly;
    let symbols = intent.symbols;
    if (!symbols.length && (followUp || draftRequest || ['chart','company','quotes','levels'].includes(group) && usePastChart)) symbols = previous?.symbols || [];
    if (ambiguous){
      return {day,generatedAt:new Date(at).toISOString(),topic:'clarify',localOnly:true,
        focus:{...previous,localOnly:!!previous.localOnly},session:{label:session.label,schedule},
        sources:[{id:'clarify',route:'ask',title:'Choose a ticker',status:'partial',source:'Current conversation',
          message:'Which ticker did you mean? Name one of '+previous.symbols.join(', ')+' to continue.',rows:[]}],
        chartSnapshots:[],draftReferences:[]};
    }
    if(!intent.symbols.length&&attachedSymbol&&['general','setups','chart','levels','quotes','playbook'].includes(group)&&!isCurrentChart)symbols=[attachedSymbol];
    if(!intent.symbols.length&&(/\b(?:current|this|my|selected) (?:setup|chart|ticker|symbol|retest)\b/i.test(question)||
      !symbols.length&&(similar||group==='playbook'&&lessonId)))symbols=[currentSymbol];
    if (group === 'chart' && !intent.symbols.length && (isCurrentChart || !symbols.length)) symbols = [currentSymbol];
    const wantsChart = !!question && !!market && !localOnly && group !== 'level-draft' &&
      (review || group === 'chart' || chartQuestion.test(intent.q) || (directFrames.length || ['setups','general'].includes(group)) && symbols.length > 0);
    if (wantsChart && !symbols.length && group !== 'setups') symbols = [currentSymbol];
    const mentions = {
      earnings: /\b(earnings|earnings calendar|eps)\b/, events: /\b(economic releases?|economic calendar|macro events?|cpi|fed decision)\b/,
      news: /\b(news|headlines?|catalysts?)\b/, sentiment: /\b(sentiment|fear|greed)\b/,
      quotes: /\b(prices?|quotes?|trading at|yields?)\b/, levels: /\b(levels?|zones?|supply|demand)\b/,
    };
    const selected = id => all || group === id || (group !== 'strategy' && group !== 'journal' && group !== 'level-draft' && mentions[id]?.test(intent.q));
    const work = [];
    const time = value => display.clockStamp(value) + ' ' + display.zoneLabel;
    const local = (id, title, route, rows, message, limited = false) => Promise.resolve(result(id, title, route,
      {status: 'ok', source: {name: 'Saved DESK records'}, message}, rows, {limited}));
    async function scanSetups(){
      let version;
      try{version=(await ruleVersions()).at(-1);}
      catch{return {rows:[],status:'unavailable',message:'Saved scan rules could not be read. Setup checks paused.'};}
      const scan=await deskSetups({market,watchlist,sheet,symbols,interval:data.preferences?.setupInterval,day,at,time,ruleVersion:version});
      for(const row of scan.rows)if(row.setup){
        row.setup.marketKey=quoteKey({symbol:row.setup.symbol,id:row.setup.listingId,group:'STOCKS'});
        row.setup.rules=version?.rules||defaultRules;
        row.setup.version=version?.id||null;
      }
      return scan;
    }
    if(similar){
      const {rows=[],truncated}=strategy?.read()||{};
      const range=dateScope.test(intent.q)?scopeDay(day,intent.q,{includeElapsed:true}):null;
      const scoped=range?rows.filter(r=>r.day>=range.from&&r.day<=range.to):rows;
      work.push(scanSetups().then(scan=>scan.status==='unavailable'?
        {id:'similar-setups',title:'Similar setups',route:'journal/strategy',source:'Recorded strategy observations',...scan}:
        historicalPatterns(scoped,scan.rows[0]?.setup,truncated)));
    }else if(group==='strategy'&&/coach me on today.{0,2} entries|repeated mistakes/.test(q)&&!q.includes('paper')){
      const combined=[...new Map([...journal,...ibkrTrades()].map(t=>[t.id,t])).values()];
      const result=personalCoach(combined,at,symbols);
      work.push(local('personal-coach','Personal coach','journal/coach',result.rows,result.message,result.limited));
    }else if(group==='strategy'){
      const {rows=[],truncated}=strategy?.read()||{};
      const range=dateScope.test(q)?scopeDay(day,q,{includeElapsed:true}):null;
      const matches=(symbol,day)=>(!symbols.length||symbols.includes(symbol))&&(!range||day>=range.from&&day<=range.to);
      const paperOnly=/\bpaper\b/.test(q);
      const scoped=rows.filter(row=>matches(row.symbol,row.day)&&(!paperOnly||row.paper)&&
        (!q.includes('skipped')||row.decision==='skip'));
      const stats=strategyStats(scoped);
      const dimension=q.includes('event')||/\b(cpi|fomc)\b/.test(q)?'event':q.includes('indicator')?'checks':q.includes('decision')?'decision':'listing';
      const groups=compareStrategies(scoped,dimension);
      const details=groups.slice(0,10).map(item=>({title:item.name,detail:[
        `${item.confirmed} confirmed of ${item.count} observations`,
        item.mean===null?'No measured returns':`${item.mean.toFixed(3)}% mean directional move across ${item.measured} measured`,
        item.simulated?`${item.simulated} paper fills · $${item.net.toFixed(2)} simulated net`:'No closed simulations',
      ].join(' · ')}));
      const overview=paperOnly?
        `${stats.count} paper reservations · ${stats.simulated} closed · ${stats.net===null?'No measured net':'$'+stats.net.toFixed(2)+' simulated net'}. `:
        `${stats.count} observations · ${stats.measured} measured over three subsequent bars. `;
      work.push(local('strategy',paperOnly?'Paper trading':'Strategy history','journal/strategy',details,
        `${overview}Underlying moves only. ${truncated?'Latest 1,000 records. ':''}Paper results exclude live executions.`,groups.length>10));
      const trades=journal.filter(t=>t.exitAt&&matches(t.symbol,marketDay(t.entryAt)));
      const coach=journalCoach(trades,{period:'all',now:at});
      const records=executionStats(trades);
      if(!paperOnly)work.push(local('coach','Journal coach','journal/coach',records.slice(0,10).map(row=>({
        title:({trades:'Vanquish',ibkr:'IBKR',broker:'Trading 212',other:'Other'})[row.broker]+' · '+row.label,detail:`${row.count} closed · $${row.gross.toFixed(2)} gross · ${row.early} early or missed retest`,
      })),coach.improvement?coach.improvement.action+' '+coach.improvement.reason+' Saved option entries only. Tags can overlap.':'No closed option entries in the saved workspace for this scope.',records.length>10));
    }
    const inheritsDraft = draftRequest && !intent.symbols.length && !previous?.localOnly;
    const inheritedFrames = (followUp || inheritsDraft) && !isCurrentChart && ['symbol-review','chart','level-draft','setups'].includes(previous?.topic)
      ? previous.chartFrames || [previous.chartFrame].filter(Boolean) : [];
    const requested = directFrames.length ? directFrames : review ? reviewFrames : inheritedFrames;
    const draftFramesForQuestion = requested.length ? requested : ['4h'];
    const draftSymbol = symbols.length === 1 ? symbols[0] : null;
    const playbook = lessons();
    const activeLesson = playbook.find(item => item.id === lessonId) || (review || draftRequest ? playbook.find(item=>item.levelMethod) : null);
    const qualified = new Map([...question.toUpperCase().matchAll(/\b((?:NASDAQ|NYSE|AMEX|NYSEARCA|CBOE):([A-Z][A-Z0-9.]{0,9}))\b/g)]
      .map(([,key,symbol])=>[symbol,key]));
    const discovered = new Map();
    if (!localOnly && ['symbol-review','chart','company','level-draft'].includes(group) && market?.listedEquity) {
      const unknown = symbols.filter(symbol=>symbol!==currentSymbol && !deskListing(symbol,watchlist) && !watchlist.some(item=>item.symbol===symbol));
      await Promise.all(unknown.map(async symbol=>discovered.set(symbol,await market.listedEquity(symbol).catch(()=>null))));
    }
    const listing = symbol => {
      const key = symbol === currentSymbol ? currentChart.key : deskListing(symbol,watchlist) || discovered.get(symbol);
      const requestedKey = qualified.get(symbol);
      if (!requestedKey || requestedKey===key) return key;
      const explicitEntry = watchlist.find(item=>item.id===requestedKey && chartableEntry(item));
      if (explicitEntry) return quoteKey(explicitEntry);
      return LEVEL_LISTINGS[symbol]?.id===requestedKey ? quoteKey(LEVEL_LISTINGS[symbol]) : null;
    };
    const draftKey = draftSymbol ? listing(draftSymbol) : null;
    const getChart = details => deskChart({...details,key:listing(details.symbol),market,readPrimaryChart,day,sessionState:session.state,time});
    const requestedCharts = wantsChart ? (symbols.length ? symbols : [currentSymbol]).flatMap(symbol => {
      const key = listing(symbol);
      const setupFrame = data.preferences?.setupInterval === 'source' ? LEVEL_FRAMES[sheet.instruments[symbol]?.timeframe] : data.preferences?.setupInterval || '2m';
      const savedFrame = symbol === currentSymbol ? currentChart.frame : preferredDeskFrame(data,key);
      const frames = requested.length ? requested : [group === 'setups' && !isCurrentChart && setupFrame ? setupFrame : savedFrame];
      return frames.map(frame=>({symbol,key,frame}));
    }) : [];
    const chartRequests = requestedCharts.slice(0, 12);
    if (requestedCharts.length > chartRequests.length) {
      work.push(Promise.resolve(result('chart-scope', 'Chart request coverage', 'overview', {status:'ok', message:
        `Loaded the first ${chartRequests.length} of ${requestedCharts.length} chart windows. Ask about fewer listings or timeframes to review the rest.`}, [], {limited:true})));
    }
    const charts = chartRequests.map(request => getChart({...request,...(review&&{window:{limit:24,summarize:true}})}));
    work.push(...charts.map(chart => chart.then(item => item.source)));
    const draftJobs = [];
    const reviewScan = review && market?.setupHistory && symbols.some(symbol=>sheet.instruments[symbol]);
    const checkingLesson=activeLesson&&symbols.length===1&&/^\s*check\s+/im.test(activeLesson.rules)&&!localOnly;
    if (selected('setups') || reviewScan || checkingLesson) work.push(scanSetups().then(scan => ({
      ...result('setups', 'Break and retest scan', 'overview', {status: 'ok', source: {name: 'DESK Top / Hot'}}, scan.rows, {limited: scan.limited}),
      status: scan.status, message: scan.message,
    })));
    if (review && !activeLesson?.levelMethod) {
      work.push(local('candles','Playbook levels','levels',[], 'Save a lesson with rules for drawing levels, or choose one under Apply lesson.'));
    }
    if (draftRequest || review && activeLesson?.levelMethod) {
      const frames = draftFramesForQuestion.filter(frame=>Object.hasOwn(draftFrames,frame));
      if (!isEquityKey(draftKey) || !frames.length) work.push(local('candles','Completed candles for draft levels','levels',[],
        'Choose one supported stock or fund and a Key levels timeframe (15m, 30m, 1h, 4h, Daily or Weekly).'));
      else {
        for (const frame of frames) {
          const id = frames.length===1 ? 'candles' : `candles-${draftSymbol.toLowerCase()}-${frame.toLowerCase()}`;
          const job = read(() => market.chart(draftKey, frame, {closedOnly:true})).then(chart => {
            const candles = chartEvidence(chart, draftKey, frame, at);
            const reference = candles.length ? {id,symbol:draftSymbol,key:draftKey,frame,provider:chart.quote?.provider || 'Yahoo Finance',candles} : null;
            const message = candles.length ? `${candles.length} completed candles for ${draftKey} on ${frame}. ${activeLesson ? `Selected method: ${activeLesson.title}.` : 'Select a playbook lesson to apply your method.'}`
                : 'There are no verified completed candles available for this request.';
            return {reference,source:result(id, frames.length===1?'Completed candles for draft levels':`${draftSymbol} · ${frame} draft candles`, 'levels',
              {status:candles.length?'ok':'unavailable',source:{name:reference?.provider||'Market chart'},fetchedAt:chart?.fetchedAt,message},
              candles.slice(-4).reverse().map(candle=>({title:time(candle.at),detail:`High ${candle.high} · Low ${candle.low} · Close ${candle.close}`})))};
          });
          draftJobs.push(job);
          work.push(job.then(item=>item.source));
        }
      }
    }
    if (group === 'watchlist') {
      const entries = watchlist.filter(item => !symbols.length || symbols.includes(item.symbol));
      work.push(local('watchlist', 'Saved watchlist', 'watchlist', entries.slice(0, 25).map(item => ({title: item.id, detail: item.group})), `${entries.length} matching listings.`, entries.length > 25));
    }
    if (group === 'playbook' || activeLesson) work.push(local('playbook', 'Strategy playbook', 'ask',
      (activeLesson ? [activeLesson] : playbook.slice(0, 12)).map(item => ({title: item.title, detail: [item.rules, item.levelMethod].filter(Boolean).join('\n\n')})),
      !playbook.length ? 'Your playbook is empty. Open Teach DESK to add a lesson.' : review && activeLesson ? `Level lesson: ${activeLesson.title}` : null,
      !activeLesson && playbook.length > 12));
    if (group === 'orderflow') {
      const names = symbols.length ? symbols.filter(symbol => mainSymbols.includes(symbol)) : mainSymbols;
      work.push(Promise.resolve(result('orderflow', 'Best bid/ask and recent prints', 'overview',
        {status: 'ok', source: {name: 'IBKR Time & Sales and BidAsk'}}, names.map(symbol => {
          const reading = orderFlow?.(symbol), quote = reading?.quote?.reading, prints = reading?.tape?.trades || [];
          return {title: symbol, detail: [quote ? `${reading.quote.status} bid ${quote.bid} × ${quote.bidSize} / ask ${quote.ask} × ${quote.askSize} · ${time(quote.at)}` : `Bid/ask ${reading?.quote?.status || 'unavailable'}`,
            prints.length ? `${reading.tape.status} time & sales: ${prints.slice(0, 3).map(trade => `${trade.price} × ${trade.size}${trade.venue ? ' ' + trade.venue : ''} · ${time(trade.at)}`).join(' / ')}` : `Time & sales ${reading?.tape?.status || 'unavailable'}`].join('\n')};
        }), {empty: 'Order flow is available for SPY and QQQ when IBKR provides readings.'})));
    }
    const companyJobs = review || group === 'company' ? symbols.map(async symbol => {
      const key = listing(symbol);
      const feed = key && company ? await read(() => company.get(key)) : null;
      return {...deskFundamentals(symbol,feed,day), symbol, key, fund:feed?.data?.fund};
    }) : [];
    work.push(...companyJobs.map(job=>job.then(item=>item.source)));
    if (filings && !localOnly) {
      work.push(...companyJobs.map(job=>job.then(async ({symbol,key,fund,source,financials})=>{
        if (!isEquityKey(key) || fund || mainSymbols.includes(symbol)) return null;
        const feed=await filings.get(symbol,day).catch(()=>({status:'unavailable',rows:[]}));
        const periodReport=financials?.quarter && feed.rows.find(row=>row.period===financials.quarter &&
          !row.amendment && ['Annual report','Quarterly report'].includes(row.kind));
        if (periodReport) source.rows.splice(1,0,{title:`SEC filing for the period ended ${periodReport.period}`,
          href:periodReport.href,detail:periodReport.title});
        return {id:'filings-'+symbol.toLowerCase(),title:`${symbol} SEC filings`,route:'watchlist',source:'SEC EDGAR',
          status:feed.status,asOf:feed.asOf || null,href:null,rows:feed.rows,limited:true,
          message:feed.message || (feed.status==='partial'?'Showing cached SEC filings.':feed.status==='unavailable'?'SEC filings are temporarily unavailable.':null)};
      })));
    }
    if (group==='company' && !companyJobs.length) {
      work.push(Promise.resolve(deskFundamentals('Company',null,day).source));
    }
    if (group === 'portfolio') {
      const snapshots = accounts().flatMap(account => account.snapshot ? [{...account.snapshot, label: account.label}] : []);
      const rows = snapshots.flatMap(snapshot => [
        ...(!symbols.length ? [{title: snapshot.label || 'Account snapshot', detail: [snapshot.asOf || snapshot.fetchedAt,
          Number.isFinite(snapshot.accountValue) && `Account value ${formatPrice(snapshot.accountValue)} ${snapshot.currency}`,
          Number.isFinite(snapshot.cash) && `Saved cash ${formatPrice(snapshot.cash)} ${snapshot.currency}`].filter(Boolean).join(' · ')}] : []),
        ...(snapshot.holdings || []).filter(holding => !symbols.length || symbols.includes(portfolioListing(holding, watchlist)?.symbol)).map(holding => ({
          title: holding.name || holding.ticker, detail: [holding.ticker, `Quantity ${holding.quantity}`, Number.isFinite(holding.value) && `Value ${formatPrice(holding.value)} ${snapshot.currency}`, snapshot.asOf || snapshot.fetchedAt].filter(Boolean).join(' · '),
        })),
      ]);
      work.push(local('portfolio', 'Saved portfolio snapshots', 'portfolio', rows.slice(0, 20), rows.length ? 'Amounts are from saved broker snapshots.' : 'No matching saved holdings.', rows.length > 20));
    }
    if (group === 'plans') {
      const plans = [...(data.plans || [])].reverse().filter(plan => !symbols.length || symbols.includes(plan.symbol));
      work.push(local('plans', 'Saved trade plans', 'journal/plans', plans.slice(0, 12).map(plan => ({title: `${plan.symbol} · ${plan.strategy}`, detail: [plan.sessionDate, plan.scenarioTitle, plan.thesis, plan.notes].filter(Boolean).join(' · ')})), `${plans.length} matching drafts.`, plans.length > 12));
    }
    if (group === 'drawings') {
      const rows = Object.entries(data.chartDrawings || {}).filter(([scope]) => !symbols.length || symbols.includes(scope.split('|')[0].split(':').at(-1))).flatMap(([scope, drawings]) => drawings.map(drawing => ({
        title: `${scope.replace('|', ' · ')} · ${drawing.type}`, detail: [drawing.text, ...drawing.points.map(point => `${point.price} at ${time(point.time * 1000)}`)].filter(Boolean).join(' · '),
      })));
      work.push(local('drawings', 'Saved chart drawings', 'overview', rows.slice(0, 18), `${rows.length} matching drawings.`, rows.length > 18));
    }
    if (group === 'transfers') {
      const range = dateScope.test(q) ? scopeDay(journalDay(at), q, {includeElapsed: true}) : null;
      const rows = (transfers?.() || []).filter(row => !range || row.date >= range.from && row.date <= range.to);
      work.push(local('transfers', 'Saved transfers and costs', 'settings/transfers', rows.slice(0, 12).map(row => ({
        title: row.description || row.recipient || 'Saved transaction', detail: [row.date, Number.isFinite(row.amount) && `${formatPrice(row.amount)} ${row.currency}`, row.sourceLabel, row.status].filter(Boolean).join(' · '),
      })), `${rows.length} matching ledger entries. See Transfers & Costs for reviewed trading totals.`, rows.length > 12));
    }
    if (group === 'reviews') {
      const range = scopeDay(day, q, {includeElapsed: true});
      const saved = (data.sessionReviews?.days || []).filter(review => review.date >= range.from && review.date <= range.to);
      work.push(local('reviews', 'Session review notes', 'journal/review', saved.slice(0, 10).map(review => ({title: review.date,route: `journal/review/${review.date}`,
        detail: [...SESSION_NOTE_FIELDS.map(([key, label]) => review[key] && `${label} — ${review[key]}`), review.reflection].filter(Boolean).join('\n')})),
      saved.length ? null : 'No review notes in that session date range.', saved.length > 10));
    }
    if (selected('events')) {
      const range = all ? {from: day, to: day} : scopeDay(day, q);
      work.push(read(() => feeds.get('calendar', range)).then(feed => {
        const items = (feed.data?.events || []).filter(event => eventDay(event) >= range.from && eventDay(event) <= range.to);
        const rows = items.slice(0, 12).map(event => ({
          title: event.title, detail: [event.date ? time(event.date) : eventDay(event), event.impact, event.status === 'cancelled' ? 'Cancelled' : event.status === 'estimated' ? 'Estimated' : '', !event.date ? event.timeLabel || 'Time not supplied' : '', event.actual != null ? `Actual ${event.actual}` : '', event.forecast != null ? `Forecast ${event.forecast}` : ''].filter(Boolean).join(' · '),
          href: event.sourceUrl || null,
        }));
        return result('events', 'Economic events', 'markets/calendar', feed, rows, {empty: `No U.S. releases listed for ${range.from}${range.to === range.from ? '' : ` to ${range.to}`}.`, limited: items.length > rows.length});
      }));
    }
    if (selected('earnings')) {
      const range = all ? {from: day, to: day} : scopeDay(day, q, {defaultWeek: true});
      const snapshots = holdings ? accounts().flatMap(account => account.snapshot ? [account.snapshot] : []) : [];
      const listings = holdings ? snapshots.flatMap(snapshot => snapshot.holdings.map(holding => portfolioListing(holding, watchlist)).filter(stockEntry)) : watchlist;
      const title = holdings ? 'Holdings earnings' : 'Watchlist earnings';
      const upstream = holdings && !listings.length
        ? Promise.resolve({status: 'unavailable', message: 'No verified U.S. company listings in your saved portfolio snapshots.'})
        : read(() => earnings.get(range));
      work.push(upstream.then(feed => {
        const items = earningsMatches(feed.data?.events || [], listings).filter(event => {
          const named = symbols.some(symbol => symbol.replaceAll('.', '-') === event.symbol.replaceAll('.', '-'));
          return symbols.length && !holdings ? named : event.watchEntries.length && (!symbols.length || named);
        });
        const rows = items.slice(0, 15).map(event => ({
          title: `${event.symbol} · ${event.name}`, detail: [event.date, reportWindow(event.window), event.status === 'reported' ? 'Reported' : 'Expected', event.epsActual != null ? `EPS ${event.epsActual}` : '', event.epsForecast != null ? `Estimate ${event.epsForecast}` : ''].filter(Boolean).join(' · '),
        }));
        const scope = holdings ? 'verified companies in your saved holdings' : symbols.length ? symbols.join(', ') : 'your watchlist';
        const source = result('earnings', title, holdings ? 'portfolio/insights/calendar' : 'markets/earnings', feed, rows, {empty: `No earnings listed for ${scope} in the available schedule (${range.from}${range.to === range.from ? '' : ` to ${range.to}`}).`, limited: items.length > rows.length});
        if (holdings && listings.length) {
          const oldest = snapshots.map(snapshot => snapshot.fetchedAt || snapshot.asOf).filter(value => Number.isFinite(Date.parse(value))).sort()[0];
          source.message = [source.message, `From saved holdings snapshots${oldest ? ' · oldest dated ' + time(oldest) : ''}. Only verified U.S. company listings are included.`].filter(Boolean).join(' ');
        }
        return source;
      }));
    }
    if (selected('news')) {
      const eligible = symbols.filter(symbol => mainSymbols.includes(symbol) || watchlist.some(item => item.symbol === symbol && chartableEntry(item)));
      const scope = !all && symbols.length ? eligible.join(',') : marketNews;
      work.push((scope ? read(() => feeds.get('news', scope)) : Promise.resolve({status: 'unavailable', message: 'Ticker headlines need a supported U.S. watchlist listing.'})).then(feed => {
        const items = (feed.data?.articles || []).filter(article => Date.parse(article.publishedAt) <= at && at - Date.parse(article.publishedAt) <= 3 * 86400000);
        const rows = items.slice(0, 5).map(article => ({
          title: article.title, detail: `${article.publisher} · ${time(article.publishedAt)}`, href: article.url,
        }));
        return result('news', 'Recent headlines', 'markets/news', feed, rows, {empty: 'No headlines in the last three days.', limited: items.length > rows.length});
      }));
    }
    if (selected('sentiment')) {
      work.push(read(() => feeds.get('sentiment')).then(feed => {
        const item = feed.data;
        const rows = item && Number.isFinite(item.score) && item.observedAt ? [{
          title: `${Math.round(item.score)} / 100 · ${item.rating}`, detail: `CNN observation · ${time(item.observedAt)}`,
        }] : [];
        return result('sentiment', 'Fear & Greed', 'sentiment', feed, rows);
      }));
    }
    if (market && (review || selected('quotes') || group === 'chart' || group === 'setups' || group === 'levels' && /\b(price|near|closest|above|below|current)\b/.test(q))) {
      const names = symbols.length && question ? symbols : /\b(market context|futures|yields?)\b/.test(q) ? marketContextSymbols : mainSymbols;
      work.push(Promise.all(names.map(async symbol => {
        const key = listing(symbol);
        const matching = chartRequests.findIndex(chart => chart.key === key && chart.frame === '2m' && mainSymbols.includes(key));
        if (matching !== -1) await charts[matching];
        const item = key ? await read(() => market.quote(key)) : null;
        return {symbol, item};
      })).then(items => {
        const rows = items.map(({symbol, item}) => {
          const quote = item?.quote;
          if (!quote || !Number.isFinite(quote.price)) return {title: symbol, detail: 'No usable quote for this listing.'};
          return {
            title: `${symbol} · ${quotePrice(quote)}${quote.currency ? ' ' + quote.currency : ''}`,
            detail: [quote.provider, quote.live ? 'Live' : item.liveFallback ? 'Fallback' : '', quote.session, quote.sessionDate, quote.observedAt ? time(quote.observedAt) : '', Number.isFinite(quote.changePercent) && `${quote.changePercent.toFixed(2)}% change`, item.status === 'stale' ? 'Cached or old' : '', quote.delayMinutes ? `${quote.delayMinutes} min source delay` : quote.live ? '' : 'Delivery may be delayed'].filter(Boolean).join(' · '),
            href: quote.sourceUrl,
            ...(item.status==='ok'&&quote.sessionDate===day&&quote.price>0&&quote.currency==='USD'&&
              quote.provider&&Date.parse(quote.observedAt)<=at&&marketDay(quote.observedAt)===day&&{observation:{symbol,price:quote.price,provider:quote.provider,observedAt:quote.observedAt,
                ...(Number.isFinite(quote.previousClose)&&quote.previousClose>0&&{previousClose:quote.previousClose}),
                ...(Number.isFinite(quote.changePercent)&&{changePercent:quote.changePercent})}}),
          };
        });
        const available = items.filter(({item}) => item?.quote);
        const feed = {
          status: available.length === items.length && available.every(({item}) => item.status === 'ok') ? 'ok' : 'stale',
          data: available.length ? {} : null, fetchedAt: available.map(({item}) => item.fetchedAt).filter(Boolean).sort()[0],
          source: {name: [...new Set(available.map(({item}) => item.quote.provider).filter(Boolean))].join(' / ') || 'Market data'},
        };
        return result('quotes', 'Market quotes', 'overview', feed, rows);
      }));
    }
    if (review || selected('levels') || group === 'chart' || group === 'setups' || group === 'level-draft') {
      const requestedDay = q.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
      const archive = data.levelHistory?.find(item => item.date === requestedDay);
      const sourceSheet = archive ? parseLevels(archive.levelText, archive.levelSourceDates) : sheet;
      const names = symbols.length && question ? symbols : /\ball (my |saved )?levels\b/.test(q) ? Object.keys(sourceSheet.instruments).slice(0, 20) : mainSymbols;
      work.push(Promise.all((requestedDay && requestedDay !== sourceSheet.date ? [] : names).map(async symbol => {
        const instrument = sourceSheet.instruments[symbol];
        if (!instrument) return null;
        const key = deskListing(symbol, watchlist), frame = LEVEL_FRAMES[instrument.timeframe];
        const current = group === 'levels' && /\b(current|flipped|price|near|close|closest|above|below|roles?)\b/.test(q) && !archive;
        let live = null;
        if (current && key && frame && market?.levelHistory) live = await read(() => market.levelHistory(key, frame, instrument.sourceDate));
        const verified = live && ['ok', 'stale'].includes(live.status) && live.bars?.length;
        const evaluated = verified ? applyZoneRoles(instrument, live.bars) : instrument;
        const zones = evaluated.zones.slice(0, 16).map(zone => `${zoneName(zone.type)} ${zone.low}–${zone.high}${zone.lastFlip ? ` (flipped ${time(zone.lastFlip.at * 1000)})` : ''}`);
        const location = current && verified && live.status === 'ok' && live.quote?.sessionDate === instrument.sourceDate && !instrument.futures ? locate(live.quote.price, evaluated).label : '';
        return {
          title: `${symbol} · ${instrument.timeframe} levels`,
          detail: [instrument.sourceDate, instrument.sourceDate !== day ? 'Different from this session date' : '', instrument.futures ? 'Futures reference, contract basis may differ' : '',
            current && (verified ? (live.status === 'stale' ? 'Cached roles' : 'Closed-candle roles') : 'Imported roles, current roles unavailable'), location,
            zones.join(' · '), instrument.zones.length > zones.length ? 'More in Key levels' : ''].filter(Boolean).join(' · '),
        };
      })).then(rows => result('levels', 'Saved levels', 'levels', {status: 'ok', source: {name: 'Your imported level sheet'}}, rows.filter(Boolean), {
        empty: `No saved levels for ${names.join(', ')}${requestedDay ? ` on ${requestedDay}` : ''}.`, limited: names.length === 20,
      })));
    }
    if (group === 'journal') {
      const broker = /\bvanquish\b/.test(q) ? 'trades' : /\b(ibkr|interactive brokers)\b/.test(q) ? 'ibkr' : /\b(trading\s*212|t212)\b/.test(q) ? 'broker' : null;
      const range = dateScope.test(q) ? scopeDay(journalDay(at), q, {includeElapsed: true}) : null;
      const synced = broker && broker !== 'ibkr' ? [] : ibkrTrades();
      const performance = /\b(p&l|pnl|win rate|performance)\b/.test(q);
      const items = [...new Map([...journal, ...synced].map(trade => [trade.id, trade])).values()].filter(trade => {
        if (performance && !trade.exitAt) return false;
        const date = journalDay(performance ? trade.exitAt : trade.entryAt);
        return (!broker || journalBroker(trade) === broker) && (!symbols.length || symbols.includes(trade.symbol)) && (!tag || trade.tags.includes(tag)) && (!range || date >= range.from && date <= range.to);
      }).sort((a, b) => b.entryAt.localeCompare(a.entryAt));
      const rows = items.slice(0, 12).map(trade => {
        const section = journalBroker(trade);
        return {
          title: `${trade.symbol} · ${trade.optionType} · ${trade.position}`,
          detail: [time(trade.entryAt), trade.exitAt ? `Closed ${time(trade.exitAt)}` : 'Open', trade.strike != null && `Strike ${trade.strike}`, ...trade.tags].filter(Boolean).join(' · '),
          route: trade.id ? `journal/${section}/${encodeURIComponent(trade.id)}` : `journal/${section}`,
        };
      });
      work.push(Promise.resolve(result('journal', 'Saved journal entries', 'journal', {
        status: 'ok', source: {name: 'Your saved workspace journal'},
        message: `${items.length} matching entr${items.length === 1 ? 'y' : 'ies'}${tag ? ` tagged ${tag}` : ''}${range ? ` (${range.from}${range.to !== range.from ? ' to ' + range.to : ''}, Skopje ${performance ? 'exit' : 'entry'} dates)` : ''}.`,
      }, rows, {limited: items.length > rows.length})));
      if (performance && items.length) {
        const stats = journalStats(items);
        work.push(local('journal-stats', 'Closed option results', 'journal/reports', [{title: `${stats.closed} closed option trades`,
          detail: `Gross ${formatPrice(stats.gross)} USD · ${stats.net == null ? 'Net unavailable (fees missing)' : `Net ${formatPrice(stats.net)} USD`} · ${formatPrice(stats.winRate)}% winners`}], 'From matching journal trades. CFD results appear separately.'));
      }
      if (cfdRead && !tag && (!broker || broker === 'broker' || /\bcfd\b/.test(q))) {
        const params = new URLSearchParams({type: 'Closed position', ...(range || {}), ...(symbols.length === 1 ? {symbol: symbols[0]} : {})});
        const cfd = cfdRead(params);
        work.push(local('cfd', 'Trading 212 CFD closes', 'journal/broker/cfd', (cfd?.items || []).slice(0, 12).map(({at, fields}) => ({
          title: fields.Symbol || fields.Instrument, detail: [time(at), fields['Total result (account currency)'] && `Broker total result ${fields['Total result (account currency)']}`, fields['Account currency']].filter(Boolean).join(' · '),
        })), `${cfd?.total || 0} matching broker-reported closed positions.`, cfd?.total > 12));
      }
    }
    const sources = (await Promise.all(work)).filter(Boolean);
    const chartSnapshots = (await Promise.all(charts)).flatMap(item => item.snapshot ? [item.snapshot] : []);
    const draftReferences = (await Promise.all(draftJobs)).flatMap(item=>item.reference?[item.reference]:[]);
    const financials = (await Promise.all(companyJobs)).flatMap(item=>item.financials?[item.financials]:[]);
    const chartAccess = !localOnly && market && (wantsChart || group==='level-draft') ? async ({symbol,frame,before,limit}) => {
      if (typeof symbol!=='string' || !/^(?:[A-Z_]{1,12}:)?[A-Z][A-Z0-9.]{0,14}!?$/.test(symbol) || typeof frame!=='string' || !Object.hasOwn(FRAMES,frame) ||
          !Number.isInteger(limit) || limit<1 || limit>120 || before!==null && (typeof before!=='string' || !(validDay(before)||/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(before)&&Number.isFinite(Date.parse(before))))) return {error:'Invalid chart listing, timeframe, candle count or history cursor.'};
      const ticker = symbol.split(':').at(-1);
      const known = marketContextSymbols.find(item => deskListing(item,watchlist)===symbol) || ticker;
      const key = listing(known);
      const primaryAlias = mainSymbols.includes(known) && LEVEL_LISTINGS[known]?.id===symbol;
      if (symbol.includes(':') && key!==symbol && !primaryAlias) return {error:`No verified DESK chart listing for ${symbol}.`};
      return getChart({symbol:known,frame,window:{before,limit}});
    } : null;
    return {
      day, generatedAt: new Date(at).toISOString(), topic: group, localOnly,
      focus: {topic: group, symbols, tag, localOnly, chartFrame: chartRequests[0]?.frame, chartFrames:group==='level-draft'?draftFramesForQuestion:[...new Set(chartRequests.map(item=>item.frame))], dateScope: q.match(dateScope)?.[0], otherScope: [...new Set(q.match(otherScope))].join(' ')},
      session: {label: session.label, schedule, nextOpen: session.nextOpen},
      sources, draftReferences, chartSnapshots, chartAccess, financials, activeLesson,
    };
  };
}
