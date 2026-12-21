import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {createDeskContext} from '../server/desk-context.mjs';
import {createDeskAssistant, createDeskBudget} from '../server/desk-assistant.mjs';

const now = () => Date.parse('2026-11-27T15:00:00Z'); // U.S. early close
const timestamp = new Date(now()).toISOString();
const workspace = () => ({
  levelText: 'LVLS 2026-11-27\nQQQ|4h|S 602-601\nSPY|30min|D 658-656\n',
  levelSourceDates: {QQQ: '2026-11-26'},
  watchText: '###STOCKS,NASDAQ:NVDA,###FUND,NASDAQ:QQQ,###CRYPTO,BITSTAMP:BTCUSD',
  journal: {trades: [{
    id: 'trade-1', firm: 'Vanquish', account: 'private-account', symbol: 'QQQ',
    optionType: 'CALL', position: 'long', entryAt: timestamp, exitAt: null,
    tags: ['Early entry'], notes: 'private-journal-note',
  }, {
    id: 'trade-2', firm: 'Vanquish', symbol: 'SPY', optionType: 'PUT', position: 'long',
    entryAt: timestamp, exitAt: null, tags: ['Early entry'],
  }]},
});

const feed = (name, data) => ({status: 'ok', source: {name}, fetchedAt: timestamp, data});
function dependencies() {
  return {
    workspace, now,
    accounts: () => [{snapshot: {
      asOf: timestamp, holdings: [{ticker: 'NVDA_US_EQ', instrumentCurrency: 'USD', quantity: 12}],
    }, id: 'private-portfolio-id'}],
    feeds: {get: async kind => {
      if (kind === 'calendar') return {...feed('Economic source', {partialCoverage: true, events: [
        {title: 'Scheduled release', calendarDate: '2026-11-27', date: null, impact: 'High', status: 'estimated', timeLabel: 'Time TBA'},
        {title: 'Out-of-range release', calendarDate: '2026-11-28', date: null, impact: 'High'},
      ]}), message: 'Partial schedule'};
      if (kind === 'news') return feed('Yahoo Finance', {articles: [
        {title: 'A dated headline', publishedAt: timestamp, url: 'https://example.com/news', publisher: 'Publisher'},
        {title: 'An old headline', publishedAt: '2026-11-10T13:00:00Z', publisher: 'Publisher'},
      ]});
      return {status: 'unavailable', data: null, message: 'Source unavailable'};
    }},
    earnings: {get: async ({from}) => feed('Nasdaq', {events: [
      {symbol: 'NVDA', name: 'NVIDIA', date: from, window: 'after', status: 'expected', epsForecast: '1.23'},
      {symbol: 'QQQ', name: 'Fund', date: from, window: 'after', status: 'expected'},
      {symbol: 'OUTSIDE', name: 'Other company', date: from, window: 'after', status: 'expected'},
    ]})},
    market: {quote: async key => key === 'SPY' ? {
      status: 'stale', fetchedAt: timestamp,
      quote: {price: 651, currency: 'USD', observedAt: timestamp, sessionDate: '2026-11-27', session: 'Regular session'},
    } : {status: 'unavailable', quote: null}},
  };
}

test('the daily briefing uses the U.S. session date and preserves source coverage and timestamps', async () => {
  const daily = await createDeskContext(dependencies())();
  const sources = Object.fromEntries(daily.sources.map(source => [source.id, source]));
  assert.equal(daily.day, '2026-11-27');
  assert.match(daily.session.schedule, /15:30–19:00 Skopje.*early close/);
  assert.equal(sources.events.status, 'partial');
  assert.deepEqual(sources.events.rows.map(row => row.title), ['Scheduled release']);
  assert.match(sources.events.rows[0].detail, /Estimated.*Time TBA/);
  assert.deepEqual(sources.earnings.rows.map(row => row.title), ['NVDA · NVIDIA']);
  assert.equal(sources.news.rows.length, 1);
  assert.equal(sources.sentiment.status, 'unavailable');
  assert.equal(sources.sentiment.rows.length, 0);
  assert.match(sources.levels.rows.find(row => row.title.startsWith('QQQ')).detail, /2026-11-26.*Different from this session/);
  assert.match(sources.quotes.rows[0].detail, /Cached or old/);
  assert.equal(sources.quotes.status, 'partial');
});

test('journal lookups filter by symbol, tag and broker and retain no private account or note in their response', async () => {
  const answer = await createDeskContext(dependencies())('Show my QQQ Vanquish trades tagged Early entry');
  assert.equal(answer.topic, 'journal');
  assert.equal(answer.sources.length, 1);
  assert.equal(answer.sources[0].rows[0].route, 'journal/trades/trade-1');
  assert.equal(answer.sources[0].rows.length, 1);
  assert.doesNotMatch(JSON.stringify(answer), /private-account|private-journal-note/);
});

test('the AI endpoint preserves local results on failure, blocks journal transmission and caches matching briefings', async () => {
  const db = new DatabaseSync(':memory:');
  let mode = 'ok', calls = 0;
  const middleware = createDeskAssistant({...dependencies(), db, key: 'test-only', fetcher: async (url, init) => {
    calls++;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(init.redirect, 'error');
    const body = JSON.parse(init.body);
    assert.equal(body.store, false);
    assert.equal(body.tools, undefined);
    assert.doesNotMatch(body.input, /private-account|private-journal-note/);
    if(mode==='comparison'){
      assert.match(body.input,/Contract comparison/);
      assert.match(body.input,/Theta/);
    }
    if (mode === 'quota') return new Response(null, {status: 429});
    const result = {answer: 'The release time is still to be announced.', sourceIds: [mode === 'comparison'?'comparison':mode === 'citation' ? 'invented' : 'events']};
    return Response.json({status: 'completed', output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(result)}]}], usage: {input_tokens: 1000, output_tokens: 50}});
  }});
  const server = createServer((req, res) => middleware(req, res, () => res.end()));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const root = `http://127.0.0.1:${server.address().port}/api/desk/`;
  const post = (path, value) => fetch(root + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value)});
  try {
    assert.equal((await (await fetch(root + 'status')).json()).aiAvailable, true);
    const baseline = await (await fetch(root + 'briefing')).json();
    assert.equal(baseline.answer, undefined);
    assert.equal(calls, 0);
    const brief = await (await post('briefing', {ai: true})).json();
    assert.deepEqual(brief.answer.sourceIds, ['events']);
    assert.equal((await (await post('briefing', {ai: true})).json()).answer.cached, true);
    const journal = await (await post('ask', {question: 'Show my QQQ trades', ai: true})).json();
    assert.equal(journal.topic, 'journal');
    assert.equal(journal.answer, undefined);
    const holdings = await (await post('ask', {question: 'Which of my holdings report earnings this week?', ai: true})).json();
    assert.equal(holdings.localOnly, true);
    assert.equal(holdings.answer, undefined);
    assert.equal(holdings.sources[0].title, 'Holdings earnings');
    assert.deepEqual(holdings.sources[0].rows.map(row => row.title), ['NVDA · NVIDIA']);
    assert.doesNotMatch(JSON.stringify(holdings), /private-portfolio-id|quantity/);
    assert.equal(calls, 1);
    mode='comparison';
    const comparison=['C','P'].map(right=>({symbol:'QQQ',expiry:'2026-11-27',strike:600,right,at:now(),bidAt:now(),askAt:now(),modelAt:now(),bid:2,ask:2.3,mode:1,theta:-.2,premiumFrame:'2m'}));
    const compared=await (await post('ask',{question:'Compare these contracts',comparison,ai:true})).json();
    assert.deepEqual(compared.answer?.sourceIds,['comparison']);
    mode = 'citation';
    const invalid = await (await post('ask', {question: 'Any economic events today?', ai: true})).json();
    assert.match(invalid.aiError, /unknown citation/);
    assert.equal(invalid.sources[0].rows.length, 1);
    mode = 'quota';
    const limited = await (await post('ask', {question: 'What economic releases are today?', ai: true})).json();
    assert.match(limited.aiError, /limiting requests/);
    assert.equal(limited.sources[0].id, 'events');
    assert.equal((await post('ask', {question: 'x'.repeat(610)})).status, 400);
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
});

test('the monthly budget reserves spend across service instances before an upstream request', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const service = createDeskBudget(db);
    for (let i = 0; i < 200; i++) assert.equal(service.reserve('2026-11'), true);
    assert.equal(createDeskBudget(db).reserve('2026-11'), false);
    service.settle('2026-11', {input_tokens: 1000, output_tokens: 100});
    assert.equal(service.reserve('2026-11'), false); // $0.097 returned, $0.10 needed
    assert.equal(service.reserve('2026-12'), true);
  } finally { db.close(); }
});

test('conversation scope, private history, video lessons and candle-anchored drafts', async () => {
  const db = new DatabaseSync(':memory:');
  const options = dependencies(), upstream = [];
  let linkReads = 0;
  const candle = (close, offset, complete = true) => ({timestamp: now() / 1000 - offset - 14400, end: now() / 1000 - offset,
    sessionDate: '2026-11-26', complete, partial: !complete, ohlc: [close, close, close - 1, close + 2]});
  options.market.chart = async (symbol, timeframe, settings) => {
    assert.equal(settings.closedOnly, true);
    return {symbol, timeframe, status: 'ok', fetchedAt: timestamp, quote: {provider: 'Yahoo Finance', observedAt: timestamp},
      candles: [candle(602, 600), candle(608, -30, false)]};
  };
  const middleware = createDeskAssistant({...options, db, key: 'fixture', videoAvailable: true,
    decodeVideo: async req => { req.resume(); return {audio: Buffer.from('test audio'), frames: [{second: 1, jpeg: Buffer.from('test frame')}], duration: 2}; },
    decodeVideoLink: async ({link,start}) => {
      linkReads++;
      assert.equal(link,'https://vz-fixture.b-cdn.net/bcdn_token=private-link-fixture/playlist.m3u8');
      assert.equal(start,60);
      return {frames:[{second:61,jpeg:Buffer.from('test frame')}],duration:2,range:{start:60,end:62,total:140}};
    },
    fetcher: async (url, init) => {
      if (url.endsWith('/audio/transcriptions')) {
        assert.equal(init.body.get('model'), 'gpt-transcribe');
        upstream.push({type: 'audio'});
        return Response.json({text: 'Use the high and close of a rejection candle.'});
      }
      const payload = JSON.parse(init.body);
      const name = payload.text.format.name;
      upstream.push({type: name, input: payload.input});
      assert.equal(payload.store, false);
      const object = name === 'desk_lesson' ? {title: 'Rejection candle', rules: 'Wait for a completed candle.', levelMethod: 'Use close to high.', evidence: 'Frame near 1s.'}
        : {answer: 'Here are the available readings.', sourceIds: [], proposals: [{type: 'S', first: 0, second: 0, firstField: 'close', secondField: 'high', reason: 'Rejection bounds.'},
          {type: 'D', first: 1, second: 1, firstField: 'low', secondField: 'high', reason: 'Unusable anchor.'}]};
      return Response.json({status: 'completed', output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(object)}]}], usage: {input_tokens: 1000, output_tokens: 50}});
    }});
  const server = createServer((req, res) => middleware(req, res, () => res.end()));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/desk/`;
  const get = async path => (await fetch(url + path)).json();
  const post = async (path, value) => (await fetch(url + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value)})).json();
  try {
    const blank = await get('lessons');
    assert.deepEqual(blank.lessons, []);
    const video = async share => fetch(url + 'analyze-video', {method: 'POST', headers: {'Content-Type': 'video/mp4', 'X-Desk-Share': share}, body: 'video fixture'});
    assert.equal((await video('')).status, 400);
    assert.equal(upstream.length, 0);
    const learned = await (await video('lesson')).json();
    assert.equal(learned.coverage.hasTranscript, true);
    assert.match(JSON.stringify(upstream[1].input), /Use the high and close|input_image/);
    assert.deepEqual(await get('lessons'), blank);
    const link='https://vz-fixture.b-cdn.net/bcdn_token=private-link-fixture/playlist.m3u8';
    const refused=await post('analyze-link',{link,start:60,share:false});
    assert.match(refused.message,/Confirm sharing/);
    assert.equal(linkReads,0);
    const linked=await post('analyze-link',{link,start:60,share:true});
    assert.equal(linkReads,1);
    assert.deepEqual(linked.coverage.range,{start:60,end:62,total:140});
    assert.doesNotMatch(JSON.stringify({linked,upstream}),/private-link-fixture|b-cdn\.net/);
    const {lessons: [lesson]} = await post('lesson', learned.lesson);

    const {chat} = await post('ask', {chatId: null, question: 'What are my QQQ levels?', ai: true});
    const {chat: continuation} = await post('ask', {chatId: chat.id, question: 'And SPY?'});
    assert.equal(continuation.turns[1].data.topic, 'levels');
    assert.deepEqual(continuation.turns[1].data.focus.symbols, ['SPY']);
    await post('ask', {chatId: chat.id, question: 'Show my QQQ trades, private-journal-token', ai: true});
    await post('ask', {chatId: chat.id, question: 'What about SPY?', ai: true});
    const {chat: saved} = await post('ask', {chatId: chat.id, question: 'Draft QQQ levels from 4h candles', ai: true, lessonId: lesson.id});
    const last = saved.turns.at(-1).data;
    assert.deepEqual(last.answer.draft.zones.map(({low, high}) => [low, high]), [[602, 604]]);
    assert.match(last.answer.draft.sheet, /QQQ\|4h\|S 604-602/);
    assert.equal(last.draftReference, undefined);
    assert.match(upstream.at(-1).input, /Use close to high/);
    assert.doesNotMatch(JSON.stringify(upstream), /private-journal-token|private-account|private-journal-note/);
    assert.equal((await get('chat?id=' + chat.id)).chat.turns.length, 5);
    assert.equal((await get('chats')).chats[0].id, chat.id);
    const imageRequest={chatId:null,question:'Read my QQQ chart',ai:true,screenshot:'data:image/jpeg;base64,/9j/ANk='};
    const calls=upstream.length;
    assert.match((await post('ask',imageRequest)).message,/confirm sharing/);
    imageRequest.shareImage=true;
    assert.match((await post('ask',{...imageRequest,question:'Show my QQQ journal trades'})).message,/stay local/);
    assert.equal(upstream.length,calls);
    const analysis=await post('ask',imageRequest);
    assert.equal(analysis.chat.turns[0].data.screenshotReviewed,true);
    assert.equal(upstream.at(-1).input[0].content[1].type,'input_image');
    assert.doesNotMatch(JSON.stringify(await get('chat?id='+analysis.chat.id)),/data:image/);
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
});

test('a current chart question shares recent IBKR candles, keeps a developing bar separate and refreshes follow-ups', async () => {
  const db = new DatabaseSync(':memory:');
  const options = dependencies(), prompts = [], requests = [];
  const quote = {provider: 'IBKR', live: true, session: 'Regular session', sessionDate: '2026-11-27', observedAt: timestamp, price: 601, currency: 'USD'};
  const completed = {timestamp:now()/1000-180, end:now()/1000-60, sessionDate:'2026-11-27', complete:true, ohlc:[600,601,599,602],volume:250};
  const developing = {...completed, timestamp:now()/1000-60, end:now()/1000+60, complete:false, ohlc:[601,603,600,604]};
  const chart = {status:'ok',provider:'IBKR',fetchedAt:timestamp,timeframe:'2m',quote,candles:[completed,developing],coverage:{hasGaps:false},
    indicators:{series:{ema9:[601,602], ema21:[599,600], vwap:[600,601]},dailyStatus:'ok',vwapStatus:'ok'}};
  options.market.livePrimaryChart = async (symbol, reader, config) => {
    requests.push([symbol,config.withEvidence]);
    return reader(symbol);
  };
  options.market.chart = async (symbol, timeframe) => ({...chart, symbol, timeframe, status:'stale', provider:'Yahoo Finance',quote:{...quote,provider:'Yahoo Finance',live:false}});
  const middleware = createDeskAssistant({...options, db, key:'fixture', videoAvailable:false,
    readPrimaryChart:symbol=>symbol==='QQQ'?{...chart,symbol}:null,
    fetcher:async (_url, request) => {
      const input = JSON.parse(JSON.parse(request.body).input);
      prompts.push(input);
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({answer:'Chart fixture.',sourceIds:[input.charts[0].id]})}]}],
        usage:{input_tokens:800,output_tokens:40}});
    }});
  const server = createServer((req,res)=>middleware(req,res,()=>res.end()));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const ask = async value => (await fetch('http://127.0.0.1:'+server.address().port+'/api/desk/ask',
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)})).json();
  try {
    const first = await ask({chatId:null,question:'What do you see on my current chart?',chartView:{key:'QQQ',frame:'2m'},ai:true});
    const firstTurn = first.chat.turns[0].data;
    assert.equal(firstTurn.topic,'chart');
    assert.equal(firstTurn.chartSnapshots,undefined);
    assert.deepEqual(firstTurn.answer.sourceIds,['chart-qqq-2m']);
    assert.match(firstTurn.sources[0].message,/Live IBKR.*Latest candle unconfirmed/);
    const snapshot = prompts[0].charts[0];
    assert.equal(snapshot.live,true);
    assert.deepEqual(snapshot.candles.map(bar=>bar.status),['completed','unconfirmed']);
    assert.equal(snapshot.candles[0].indicators.vwap,600);
    assert.equal(snapshot.candles[1].closedAt,undefined);
    const next = await ask({chatId:first.chat.id,question:'And SPY?',ai:true});
    const fallback = next.chat.turns[1].data.sources[0];
    assert.match(fallback.message,/Yahoo Finance fallback.*Cached or old history/);
    assert.equal(fallback.status,'partial');
    assert.equal(prompts[1].charts[0].live,false);
    assert.deepEqual(requests,[['QQQ',true],['SPY',true]]);
    await ask({chatId:first.chat.id,question:'Review my QQQ journal against the 2-minute chart',ai:true});
    assert.equal(prompts.length,2);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    db.close();
  }
});

test('TSLA chart requests resolve every named interval and cite older windows without using the active QQQ chart', async () => {
  const options = dependencies(), requests = [], db = new DatabaseSync(':memory:');
  const frames = ['W','D','4h','1h'];
  options.market.chart = async (symbol, frame, config) => {
    requests.push({symbol,frame,...config});
    const offset = frames.indexOf(frame) * 10;
    const end = Date.parse(config.window?.before || timestamp)/1000 - 86400;
    const candles = [3,2].map(n => ({timestamp:end-n*86400,end:end-(n-1)*86400,
      sessionDate:'2026-11-20',complete:true,partial:false,ohlc:[300+offset,301+offset,299+offset,302+offset]}));
    return {symbol,timeframe:frame,candles,status:'ok',fetchedAt:timestamp,
      quote:{provider:'Yahoo Finance',observedAt:timestamp},history:{nextBefore:'2026-10-21T13:30:00.000Z'}};
  };
  const middleware = createDeskAssistant({...options,db,key:'fixture',videoAvailable:false,fetcher:async (_url, request) => {
    const body = JSON.parse(request.body);
    assert.equal(body.tools[0].name,'read_chart');
    const reason = {type:'reasoning',summary:[],encrypted_content:'opaque'};
    if (Array.isArray(body.input)) {
      assert.deepEqual(body.input[1],reason);
      const tool = body.input.at(-1);
      assert.equal(tool.call_id,'call_daily');
      const history = JSON.parse(tool.output);
      assert.equal(history.symbol,'NASDAQ:TSLA');
      assert.ok(history.candles.every(bar => bar.at < '2026-10-23'));
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',
        text:JSON.stringify({answer:'Daily history is available.',sourceIds:[history.id]})}]}]});
    }
    const input = JSON.parse(body.input);
    if (input.levelHandoffs) {
      const proposals = input.levelHandoffs.map(({id:sourceId})=>({sourceId,type:'D',first:0,firstField:'low',second:1,secondField:'open',reason:'Fixture'}));
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',
        text:JSON.stringify({answer:'Four level drafts.',sourceIds:input.levelHandoffs.map(item=>item.id),proposals})}]}]});
    }
    assert.deepEqual(body.include,['reasoning.encrypted_content']);
    assert.deepEqual(input.charts.map(({symbol,timeframe})=>[symbol,timeframe]),frames.map(frame=>['NASDAQ:TSLA',frame]));
    return Response.json({status:'completed',output:[reason,{type:'function_call',name:'read_chart',call_id:'call_daily',
      arguments:JSON.stringify({symbol:'NASDAQ:TSLA',frame:'D',before:'2026-10-23',limit:70})}]});
  }});
  const server = createServer((req,res)=>middleware(req,res,()=>res.end()));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const ask = async ({question,chatId}) => (await fetch('http://127.0.0.1:'+server.address().port+'/api/desk/ask',
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question,chatId,chartView:{key:'QQQ',frame:'D'},ai:true})})).json();
  try {
    const {chat} = await ask({question:'Read the TSLA weekly, daily, 4H and 1H charts',chatId:null});
    const result = chat.turns[0].data;
    assert.deepEqual(result.focus.chartFrames,frames);
    assert.deepEqual(result.focus.symbols,['TSLA']);
    assert.match(result.answer.sourceIds[0],/^chart-tsla-d-\d+$/);
    assert.equal(result.sources.find(source=>source.id===result.answer.sourceIds[0]).status,'ok');
    assert.equal(result.chartAccess,undefined);
    assert.deepEqual(requests.map(({symbol,frame})=>[symbol,frame]),[...frames,'D'].map(frame=>['NASDAQ:TSLA',frame]));
    assert.deepEqual(requests.at(-1).window,{before:'2026-10-23',limit:70});

    const followUp = await ask({question:'Now draw levels for those charts',chatId:chat.id});
    const drafts = followUp.chat.turns[1].data.answer.drafts;
    assert.deepEqual(drafts.map(({frame,zones})=>[frame,zones[0].low,zones[0].high]),
      frames.map((frame,index)=>[frame,299+index*10,300+index*10]));

    const full = await ask({question:'TSLA',chatId:null});
    const review = full.chat.turns[0].data;
    assert.deepEqual(review.reviewCharts.map(({key,frame})=>[key,frame]),frames.map(frame=>['NASDAQ:TSLA',frame]));
    assert.ok(review.reviewCharts.every(chart=>chart.candles.length===2 && chart.provider==='Yahoo Finance'));
    assert.equal(review.chartSnapshots,undefined);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    db.close();
  }
});

test('a bare ticker runs the full review with the newest saved level method, and focused follow-ups keep the ticker', async () => {
  const options = dependencies();
  const listed = [];
  options.market.listedEquity = async symbol => {
    listed.push(symbol);
    return symbol==='ORCL'?'NYSE:ORCL':null;
  };
  options.market.chart = async (symbol,timeframe,{closedOnly,window}) => {
    assert.equal(symbol,'NYSE:ORCL');
    assert.ok(closedOnly || window.summarize);
    const candles = [{timestamp:now()/1000-172800,end:now()/1000-86400,sessionDate:'2026-11-25',
      complete:true,partial:false,ohlc:[100,101,99,102]}];
    return {symbol,timeframe,candles,status:'ok',fetchedAt:timestamp,completedHistory:{completedCount:250,
      first:'2025-01-02T14:30:00Z',last:timestamp,highestHigh:{price:120},lowestLow:{price:80}},
      quote:{provider:'Yahoo Finance',observedAt:timestamp}};
  };
  options.market.quote = async key => {
    assert.equal(key,'NYSE:ORCL');
    return {status:'ok',quote:{provider:'Yahoo Finance',price:101,currency:'USD',observedAt:timestamp}};
  };
  options.company = {get:async key => {
    assert.equal(key,'NYSE:ORCL');
    return {status:'stale',fetchedAt:timestamp,data:{
      name:'Fixture company',financialCurrency:'USD',quarter:'2026-09-30',profile:{industry:'Software'},
      groups:[{title:'Profitability',ids:['margin']}],metrics:{margin:{label:'Operating margin',format:'percent',value:0.21}},
      annual:[{period:'2025',revenue:151,income:23}],quarterly:[{period:'3Q2026',revenue:45,income:0}],
      earnings:{dates:['2026-10-20','2026-12-08'],estimated:true,series:[{basis:'GAAP',history:[{period:'3Q2026',actual:0,estimate:0.12}]}]},
    }};
  }};
  options.filings = {get:async (symbol,day) => {
    assert.equal(symbol,'ORCL');
    assert.equal(day,'2026-11-27');
    return {status:'ok',rows:[{title:'Quarterly report · 10-Q',kind:'Quarterly report',period:'2026-09-30',href:'https://www.sec.gov/Archives/edgar/data/1341439/report.htm'}]};
  }};
  const old = {id:'old',title:'Older method',levelMethod:'Use the wick'};
  const latest = {id:'new',title:'Latest method',levelMethod:'Use closed reversal candles'};
  const notes = {id:'notes',title:'Notes only',rules:'Watch the market'};
  const context = createDeskContext({...options,lessons:()=>[notes,latest,old]});

  const review = await context('ORCL',{chartView:{key:'QQQ',frame:'2m'}});
  assert.equal(review.topic,'symbol-review');
  assert.deepEqual(review.chartSnapshots.map(item=>[item.timeframe,item.completedHistory.completedCount]),
    [['W',250],['D',250],['4h',250],['1h',250]]);
  assert.deepEqual(review.draftReferences.map(item=>item.frame),['W','D','4h','1h']);
  assert.equal(review.activeLesson?.id,latest.id);
  assert.ok(review.sources.some(source=>source.id==='quotes' && source.rows[0].title.startsWith('ORCL')));
  assert.equal(review.sources.find(source=>source.id==='company-orcl').status,'partial');
  assert.ok(review.sources.find(source=>source.id==='company-orcl').rows.some(row=>row.title==='SEC filing for the period ended 2026-09-30'));
  assert.equal(review.sources.find(source=>source.id==='filings-orcl').rows.length,1);
  assert.equal(review.financials[0].quarterly[0].income,0);
  assert.deepEqual(review.financials[0].earnings.upcomingDates,['2026-12-08']);
  assert.equal(review.financials[0].earnings.series[0].history[0].actual,0);
  assert.deepEqual(listed,['ORCL']);

  const followUp = await context('Fundamentals?',{previous:review.focus});
  assert.equal(followUp.topic,'company');
  assert.equal(followUp.financials[0].symbol,'ORCL');
  assert.deepEqual(followUp.chartSnapshots,[]);
  const redraw = await context('Draw levels',{previous:review.focus});
  assert.equal(redraw.activeLesson?.id,latest.id);
  assert.deepEqual(redraw.draftReferences.map(item=>item.frame),['W','D','4h','1h']);
  const selected = await context('Analyze ORCL',{lessonId:old.id});
  assert.equal(selected.activeLesson?.id,old.id);
  const withoutLesson = await createDeskContext(options)('ORCL');
  assert.equal(withoutLesson.draftReferences.length,0);
  assert.match(withoutLesson.sources.find(source=>source.id==='candles').message,/Save a lesson/);
});

test('temporal follow-ups keep the current symbol while explicit NOW requests still resolve',async()=>{
  const context=createDeskContext(dependencies());
  const {focus:previous}=await context('Show my saved QQQ levels');
  for(const prompt of ['What about now?','How about now?','And now','now?']){
    const next=await context(prompt,{previous});
    assert.deepEqual(next.focus.symbols,['QQQ']);
    assert.equal(next.topic,'levels');
  }
  const explicit=await context('Quote for $NOW',{previous});
  assert.deepEqual(explicit.focus.symbols,['NOW']);
});
