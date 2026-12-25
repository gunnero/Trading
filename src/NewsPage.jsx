import {usePortfolioPrivacy} from './PortfolioPrivacy';
import {usePortfolioResource} from './PortfolioTools';
import {portfolioListing} from './data/portfolio-listings.mjs';
import {optionKey} from './useDeskView';
import {useMarketChart} from './useMarketData';
import {readView,writeView} from './useDeskView';
import {useRecords,RecordStatus} from './PrivateRecords';
import {newsGroups,categories,changeAt,personalizedNews} from './data/news-review.mjs';
import {useState,useEffect} from 'react';
import {ArrowsClockwise,CaretRight,Newspaper} from '@phosphor-icons/react';
import {PageHeader} from './PageHeader';
import {NewsImage} from './Briefing';
import {useDisplayTime} from './DisplayTime';
import {useFeed,useMinuteClock,Unavailable} from './Feeds';
import {quotePrice,quoteTone,quoteDelay,quoteSourceLabel} from './data/quotes.mjs';
import './news.css';

const YAHOO='https://finance.yahoo.com/';
function NewsQuotes({quotes,onOpen}){
  const {quoteStamp}=useDisplayTime();
  return <section className="news-quotes" aria-label="Market context">{['NQ','ES','VIX'].map(symbol=>{
    const result=quotes[symbol],q=result?.quote,percent=q?.changePercent;
    const detail=q?`${quoteSourceLabel(result)} · ${quoteDelay(q)} · ${quoteStamp(q)}${result.status==='stale'?' · Cached / old quote':''}`:result?.message||'Source reading unavailable';
    return <button key={symbol} aria-label={`Open ${symbol} chart`} id={`news-open-${symbol}`} aria-labelledby={`news-open-${symbol} news-symbol-${symbol} news-price-${symbol} news-change-${symbol}`+(!q||result.status==='stale'?' news-age-'+symbol:'')} aria-describedby={`news-source-${symbol}`} aria-haspopup="dialog" title={detail} onClick={()=>onOpen(symbol)}><strong id={`news-symbol-${symbol}`}>{symbol} </strong><span id={`news-price-${symbol}`}>{quotePrice(q)} </span><b id={`news-change-${symbol}`} className={quoteTone(q)}>{Number.isFinite(percent)?`${percent>=0?'+':''}${percent.toFixed(2)}%`:'—'}</b>{(!q||result.status==='stale')&&<small className="amber" id={`news-age-${symbol}`}>{q?'Cached':result?.status==='loading'?'Loading…':'Unavailable'}</small>}<span id={`news-source-${symbol}`} className="sr-only">{detail}</span></button>;
  })}</section>;
}
function Article({article,lead=false}){
  const {marketTime,zoneLabel}=useDisplayTime();
  return <a className={`news-article ${lead?'news-lead':''}`} href={article.url} target="_blank" rel="noopener noreferrer">
    <div className="news-article-copy">
      {lead&&<span className="news-lead-label">{article.rank?'Priority match':'Latest headline'}</span>}<h3>{article.title}</h3>
      <div className="news-article-meta"><span className="news-meta">{article.publisher}<span>·</span>{article.publishedAt?<time dateTime={article.publishedAt}>{marketTime(article.publishedAt)} {zoneLabel}</time>:<span>Time not supplied</span>}</span>{lead&&<span className="news-read-original">Read original article<CaretRight size={14}/></span>}</div>
    </div>
    <NewsImage image={article.image} priority={lead}/>
    {!lead&&<CaretRight size={15}/>}</a>;
}
function articleGroups(articles,now,displayDay,marketTime){
  const groups=new Map(),today=displayDay(now);
  for(const article of articles){
    const time=Date.parse(article.publishedAt),day=Number.isFinite(time)?displayDay(time):null;
    const label=!day?'Time not supplied':day===today?(time>=now-2*60*60*1000?'Newest':'Earlier today'):marketTime(time,{hour:undefined,minute:undefined,year:'numeric'});
    if(!groups.has(label))groups.set(label,[]);
    groups.get(label).push(article);
  }
  return [...groups];
}
function Reaction({symbol,article}){
  const result=useMarketChart(symbol,'D',true,900000,{view:'history'});
  const point=changeAt(result.candles,article.publishedAt);
  return <p>{symbol} · {point?point.before+' → '+point.after+' · '+point.percent.toFixed(2)+'%':'No matching closes'} · Yahoo Finance · {result.status}</p>;
}
function Story({article,lead,records,ask,last}){
  const [compare,toggle]=useState(false);
  const {title,url,publisher,publishedAt,economy}=article;
  const saved=records.entries.some(row=>row.key===url);
  return <article className="news-story">
    <Article article={article} lead={lead}/>
    <div className="story-actions">
      {last>0&&Date.parse(publishedAt)>last&&<strong>New</strong>}
      <span>{article.topic}</span>
      {!!article.rank&&<strong>{article.reasons.join(' · ')} · {article.matches.join(', ')}</strong>}
      <button type="button" disabled={records.busy} aria-pressed={saved} onClick={()=>records.change(url,saved?null:{title,url,publisher,publishedAt:publishedAt||'',economy:String(!!economy)})}>{saved?'Unsave':'Save'}</button>
      <button type="button" onClick={()=>ask(article)}>Ask DESK</button>
      {publishedAt&&<button type="button" aria-expanded={compare} onClick={()=>toggle(!compare)}>Price change</button>}
      {!!article.also.length&&<details><summary>Other sources ({article.also.length})</summary>
        {article.also.map(a=><a key={a.url} title={a.title} href={a.url} target="_blank" rel="noopener noreferrer">{a.publisher}</a>)}</details>}
    </div>
    {compare&&<div className="story-response">Regular closes around publication · timing alone cannot establish a cause.
      {['SPY','QQQ'].map(symbol=><Reaction key={symbol} symbol={symbol} article={article}/>)}</div>}
  </article>;
}
function Visit({scope,items,children}){
  const key='desk.news.visit.'+scope;
  const [last]=useState(()=>readView(key));
  useEffect(()=>{
    const latest=Math.max(0,...items.map(a=>Date.parse(a.publishedAt)||0).filter(t=>t<=Date.now()));
    if(latest>Number(readView(key)||0))writeView(key,latest);
  },[key,items]);
  return children(last);
}
function personalFeed(market,watch){
  if(!watch)return market;
  const feeds=[market,watch];
  const articles=feeds.flatMap(feed=>feed.data?.articles||[]).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
  const loading=feeds.some(feed=>feed.status==='loading');
  const missing=feeds.filter(feed=>!feed.data).length;
  const status=loading?'loading':missing===2?'unavailable':missing?'partial':
    feeds.some(feed=>feed.status==='stale')?'stale':'ok';
  return {
    status,
    data:articles.length||(!loading&&missing===0)?{articles}:null,
    message:missing===1?'One feed is unavailable. No headlines from the other feed.':'Unable to load either feed. Try refreshing the source.',
    refreshing:feeds.some(feed=>feed.refreshing),
    refresh(){market.refresh();watch.refresh();}
  };
}

export default function NewsPage({watchlist,marketFeed,quotes,onOpenMarket,ask,tracked}){
  const {marketTime,clockTime,displayDay,zoneLabel,quoteStamp}=useDisplayTime(),now=useMinuteClock();
  const [scope,setScope]=useState('markets'),[selected,setSelected]=useState('all'),[economy,setEconomy]=useState(false);
  const stocks=watchlist.filter(x=>['STOCKS','FUND','DEPOSITARY RECEIPT'].includes(x.group)&&['NASDAQ','NYSE','AMEX','CBOE','NYSEARCA','NYSEAMERICAN','BATS'].includes(x.exchange));
  const current=selected==='all'||stocks.some(s=>s.symbol===selected)?selected:'all';
  const personal=scope==='personal';
  const privacy=usePortfolioPrivacy();
  const [account,selectAccount]=useState('');
  const portfolios=usePortfolioResource(personal&&!privacy.privateMode?'':null);
  const accounts=privacy.privateMode?[]:(portfolios.data?.data?.accounts||[]).filter(a=>a.environment!=='demo'&&a.snapshot);
  const active=accounts.find(a=>a.id===account);
  const held=(active?.snapshot.holdings||[]).filter(h=>h.quantity>0).map(h=>({symbol:portfolioListing(h,watchlist)?.symbol,name:h.name,kind:'Holding'}));
  const chosen=readView(optionKey);
  const marketKey=chosen?.selected?chosen.marketKey:null;
  const selectedSymbol=['SPY','QQQ'].includes(marketKey)?marketKey:stocks.find(s=>s.id===marketKey)?.symbol;
  const signals=[{symbol:tracked,kind:'Active'},{symbol:selectedSymbol,kind:'Selected'},...held,
    ...stocks.map(s=>({symbol:s.symbol,name:quotes[s.id]?.quote?.name,kind:'Watchlist'}))];
  const symbols=current==='all'||personal?[...new Set(stocks.map(s=>s.symbol))].slice(0,60):[current];
  const watchFeed=useFeed((scope==='watchlist'||personal)&&symbols.length?`/api/news?symbols=${encodeURIComponent([...new Set(symbols)].sort().join(','))}`:null);
  const records=useRecords('/api/saved-news');
  const [search,query]=useState(''),[category,choose]=useState(''),[date,setDate]=useState(''),[digest,setDigest]=useState(false);
  const archive=scope==='saved';
  const bookmarks=records.entries.map(({value:a})=>({...a,id:a.url,economy:a.economy==='true'})).filter(a=>a.title&&a.publisher&&/^https:\/\//i.test(a.url)).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
  const feed=personal?personalFeed(marketFeed,symbols.length?watchFeed:null):archive?{data:{articles:bookmarks}}:scope==='markets'?marketFeed:watchFeed;
  const emptyWatch=scope==='watchlist'&&!symbols.length;
  const detail=feed=>feed.status+(feed.fetchedAt?' · '+marketTime(feed.fetchedAt)+' '+zoneLabel:'');
  const items=feed.data?.articles||[];
  const grouped=newsGroups(items.filter(a=>(!economy||a.economy)&&
    (!date||(a.publishedAt&&displayDay(Date.parse(a.publishedAt))===date))&&
    (!digest||(a.publishedAt&&displayDay(Date.parse(a.publishedAt))===displayDay(now)))&&
    (a.title+' '+a.publisher).toLowerCase().includes(search.trim().toLowerCase())))
    .filter(a=>!category||a.topic===category);
  const articles=personal?personalizedNews(grouped,signals):grouped;
  const lead=articles[0];
  const groups=personal?(articles.length>1?[["By relevance, then time",articles.slice(1)]]:[]):articleGroups(articles.slice(1),now,displayDay,marketTime),stamp=feed.fetchedAt;
  const status=emptyWatch?'No listings':feed.status==='loading'?'Loading…':feed.status==='stale'?'Cached':feed.status==='partial'?'Partial coverage':feed.status==='unavailable'?'Unavailable':null;
  const source=<div className="news-source-status"><span>Source: <a href={YAHOO} target="_blank" rel="noopener noreferrer">Yahoo Finance</a>{stamp&&<> · Last refresh: <time dateTime={stamp} title={`${marketTime(stamp)} ${zoneLabel}`}>{displayDay(stamp)===displayDay(now)?clockTime(stamp):marketTime(stamp)} {zoneLabel}</time></>}{status&&<span className="amber"> · {status}</span>}</span><button className="icon-button" aria-label="Refresh source" title="Refresh headlines" onClick={feed.refresh} disabled={emptyWatch||feed.status==='loading'||feed.refreshing}><ArrowsClockwise size={17}/></button></div>;
  return <div className="news-page"><PageHeader title="News" description="Headlines for your U.S. session." actions={archive?'Saved headlines':source} beforeNavigation={<NewsQuotes quotes={quotes} onOpen={onOpenMarket}/>}/>
    <section className="news-panel" aria-label="Market and watchlist news">
      <div className="news-controls"><div className="segmented" role="group" aria-label="News scope">{[['markets','U.S. market'],['watchlist','My watchlist'],['personal','For me'],['saved','Saved']].map(([value,label])=><button key={value} className={scope===value?'selected':''} aria-pressed={scope===value} onClick={()=>{setScope(value);if(value!=='watchlist')setSelected('all');}}>{label}</button>)}</div><select aria-label="News symbol" value={current} onChange={e=>{setSelected(e.target.value);setScope('watchlist');}}><option value="all">Ticker: All</option>{stocks.map(s=><option key={s.id} value={s.symbol}>{s.symbol}</option>)}</select><label className="check-label"><input type="checkbox" checked={economy} onChange={e=>setEconomy(e.target.checked)} aria-label="Economy headlines only"/>Economy only</label></div>
      {stocks.length>60&&current==='all'&&(scope==='watchlist'||personal)&&<small>News coverage uses the first 60 unique watchlist symbols.</small>}
      {personal&&<div className="news-search">
        {!privacy.privateMode&&<select aria-label="Prioritize portfolio holdings" value={active?.id||''} onChange={e=>selectAccount(e.target.value)}>
          <option value="">Choose portfolio for local matching</option>
          {accounts.map(a=><option key={a.id} value={a.id}>{a.platform} · {a.label}</option>)}
        </select>}
        <small>Matches headlines to active and last selected contracts, verified holdings and watched tickers. Portfolio matching stays in this tab. Market · {detail(marketFeed)} · Watchlist · {symbols.length?detail(watchFeed):'Empty'}
          {privacy.privateMode?' · Portfolio hidden':portfolios.error?' · Holdings unavailable':active?' · '+held.filter(h=>h.symbol).length+' eligible holdings':''}</small>
      </div>}
      <div className="news-search">
        <input type="search" aria-label="Search news" placeholder="Headline or publisher" value={search} onChange={e=>query(e.target.value)}/>
        <select aria-label="Headline topic" value={category} onChange={e=>choose(e.target.value)}><option value="">All topics</option>{categories.map(c=><option key={c}>{c}</option>)}</select>
        <input type="date" value={date} aria-label="Publication date" onChange={e=>{setDate(e.target.value);setDigest(false);}}/>
        <button type="button" aria-pressed={digest} onClick={()=>{setDate('');setDigest(!digest);}}>Today’s digest</button>
        {tracked&&stocks.some(s=>s.symbol===tracked)&&<button type="button" onClick={()=>{setSelected(tracked);setScope('watchlist');}}>Tracked · {tracked}</button>}
        {(search||date||category||economy||digest)&&<button type="button" onClick={()=>{query('');setDate('');choose('');setEconomy(false);setDigest(false);}}>Clear filters</button>}
      </div>
      {(archive||records.error)&&<RecordStatus records={records} label="saved headlines"/>}
      {digest&&(!archive||records.ready)&&<div className="news-digest"><b>Today · {zoneLabel}</b>{categories.filter(c=>articles.some(a=>a.topic===c)).map(c=>{
        const matches=articles.filter(a=>a.topic===c);
        return <p key={c}>{c} ({matches.length}) · <a href={matches[0].url} target="_blank" rel="noopener noreferrer">{matches[0].title}</a></p>;
      })}</div>}
      {archive&&!records.ready?null:archive&&!bookmarks.length?<div className="feed-empty"><strong>No saved headlines yet</strong><p>Choose Save on a headline to find it here.</p></div>:emptyWatch?<div className="feed-empty"><strong>No U.S. listings in this watchlist</strong><p>Add stocks, ETFs or ADRs to follow their news.</p></div>:!feed.data?<Unavailable feed={feed}/>:!lead?<div className="feed-empty"><Newspaper size={26}/><strong>No headlines returned for this selection</strong><p>Try clearing the filters or choosing another news source.</p></div>:<Visit key={scope+current} scope={scope+current} items={items}>{last=><div className="news-list"><Story records={records} ask={ask} article={lead} lead last={archive?0:last}/>{groups.map(([label,items])=><section className="news-group" key={label} aria-label={label}><h2>{label}</h2>{items.map(article=><Story key={article.id} records={records} article={article} ask={ask} last={archive?0:last}/>)}</section>)}</div>}</Visit>}
      {feed.status==='stale'&&<p className="news-warning" role="status">Showing cached headlines while the source reconnects.</p>}
      {archive?<p className="news-footer">Saved headline snapshots and publisher links. Article text is not stored.</p>:<footer className="news-footer"><div><span>Automatic refresh: every 10 min.</span><span>Source: Yahoo Finance{status?` (${status.toLowerCase()})`:''}.</span></div><details><summary>Source details</summary><p>{personal?'Market and eligible watchlist feeds, ranked by relevance and time.':scope==='markets'?'Headlines from SPY, QQQ, IWM and DIA feeds.':`Yahoo headlines for ${current==='all'?'the U.S.-listed stocks, ETFs and ADRs in your watchlist':current}.`} {economy?'Economy view matches topics such as the Fed, inflation and jobs in returned headlines.':'Publisher selection may include related companies and global stories affecting U.S. markets.'} Newest groups articles from the last two hours today in {zoneLabel}. Original articles may require a subscription.</p><p>Market context uses Yahoo Finance quotes. {['NQ','ES','VIX'].map(symbol=>{const result=quotes[symbol],q=result?.quote;return <span key={symbol}>{symbol}: {q?`${quoteDelay(q)} · ${quoteStamp(q)}${result.status==='stale'?' · Cached / old':''}`:'Unavailable'}. </span>;})}</p></details></footer>}
    </section>
  </div>;
}
