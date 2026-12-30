import {useBreadthHistory} from './useBreadthHistory';
import {PrivateDesk} from './PrivateDesk';
import {PhoneBar} from './PhoneBar';
import {useDevicePush} from './DevicePush';
import {useDelivery} from './AlertDelivery';
import {MarketReminders} from './MarketReminders';
import {validateDrawings as validateChartScope} from './data/drawings.mjs';
import {ExtendedCandles} from './ExtendedCandles';
import {SetupFrames} from './SetupFrames';
import {SessionGrid} from './SessionGrid';
import {DailyObjectives} from './DailyObjectives';
import {MonitorMode} from './MonitorMode';
import {OpportunityBoard} from './OpportunityBoard';
import {WatchBreadth} from './WatchBreadth';
import {SessionConditions} from './SessionConditions';
import {SessionHeader} from './SessionHeader';
import {optionListings} from './data/option-listings.mjs';
import {useDensity} from './DeskDensity';
import {useRecent,RecentProvider} from './RecentDestinations';
import {useNavigationGroups} from './NavigationSettings';
import {UpdateNotice,lazyPage} from './UpdateNotice';
import {pages} from './route-loading';
import {OfflineReview} from './OfflineReview';
import {CrossMarket} from './CrossMarket';
import {FloatingDesk} from './FloatingDesk';
import {ClosingReport} from './ClosingReport';
import {DeskInbox} from './DeskInbox';
import {ReturnBrief} from './ReturnBrief';
import {TradeContext} from './TradeUpdates';
import {ActiveTrade,useActiveTrade} from './ActiveTrade';
import {DeskRail,activeDestination} from './DeskRail';
import {RangeContext,RangeInbox} from './RangeAlerts';
import {MorningPrep} from './MorningPrep';
import {useDeskShortcuts} from './DeskShortcuts';
import {CommandPalette} from './CommandPalette';
import {SidebarRisk,RiskProvider} from './SidebarRisk';
import {DashboardLayout,LayoutEditor,useDashboardLayout} from './DashboardLayout';
import {useLevelAlerts,LevelAlerts,InboxButton} from './LevelAlerts';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {startPage,useDeskScroll,readView,writeView} from './useDeskView';
import {usePortfolioNotifications,PortfolioNotice} from './PortfolioNotifications';
const DetachedChart=React.lazy(()=>import('./DetachedChart').then(module=>({default:module.DetachedChart})));
const DayRecap=lazyPage(()=>import('./DayRecap'));
const OptionsChain=lazyPage(pages['options']);
const PortfolioInsights=lazyPage(()=>import('./PortfolioInsights'));
const PortfolioActivity=lazyPage(()=>import('./PortfolioActivity'));
import TransfersNet from './TransfersNet';
import {PageHeader,PageNavigation} from './PageHeader';
import {ChatCircleText,Table,ArrowsOut,ArrowsIn,Rows} from '@phosphor-icons/react';
import {AskDeskPage,DailyBriefing} from './DeskAssistant';
import {SetupLossNotice,useDeskSetupAlerts,useSetupLosses} from './DeskSetupAlerts';
import {canonicalRoute,routeView,routeGroup,marketTabs,portfolioTabs} from './data/navigation.mjs';
import {journalRouteTab} from './data/journal-navigation.mjs';
import {useDisplayTime} from './DisplayTime';
import {DisplayTimeProvider} from './DisplayTime';
import { Briefcase, ChartBar, LockKey, UserCircle, SignOut, SquaresFour, Tag, SlidersHorizontal, CalendarBlank, Plus, CaretRight, X, MagnifyingGlass, ArrowUpRight, Minus, Check, Info, DownloadSimple, List, Clock, Notebook, WarningCircle, Gear, Gauge, Copy, ListBullets } from '@phosphor-icons/react';
import {Modal} from './DeskModal';
import {PlanDialog} from './PlanDialog';
import {ImportDialog} from './ImportDialog';
import {WorkspaceConflict} from './WorkspaceConflict';
import './edit-dialogs.css';
import {AppearanceSwitch} from './AppearanceSwitch';
import {useAuth} from './Auth';
import {settingsCategory} from './settings-navigation';
const SettingsPage=lazyPage(pages.settings);
const SentimentPage=lazyPage(()=>import('./SentimentPage'));
const MarketsHome=lazyPage(()=>import('./MarketsHome'));
const EarningsPage=lazyPage(()=>import('./EarningsPage'));
const TradeJournal=lazyPage(pages['journal']);
const TransfersPage=lazyPage(()=>import('./TransfersPage'));
const PortfolioManager=lazyPage(pages['portfolio']);
import { PriceChart, Sparkline } from './Charts';
import { useBriefing, BriefingStrip, SidebarSentiment, TV_SCRIPT } from './Briefing';
import { formatDate, zoneText, zoneName, parseLevels, matchingInstrument, locate, toneFor } from './data/market';
import { useWorkspace } from './useWorkspace';
import { MarketClock, MarketHours } from './MarketClock';
import {MarketContextChart} from './MarketContextChart';
import EconomicCalendar from './EconomicCalendar';
const NewsPage=lazyPage(pages['markets/news']);
import {MarketGroups} from './MarketGroups';
import {DailyMove} from './DailyMove';
import {useOptionWalls,WallBar} from './OptionWalls';
import {marketGroups,CONTEXT_INSTRUMENTS,CONTEXT_TITLES} from './data/market-context.mjs';
import {LEVEL_FRAMES} from './data/zone-roles.mjs';
import {useZoneRoles} from './ZoneRoles';
import {useMarketQuotes, useMarketChart} from './useMarketData';
import {IbkrIndicator,IbkrStatusProvider} from './IbkrLiveConnection';
import {IbkrMarketPreview} from './IbkrMarketPreview';
import {IbkrOrderFlow} from './IbkrOrderFlow';
import {listingQuote,quoteKey,quotePrice,quoteChange,quoteTone,quoteDelay,quoteSourceLabel,entryState,isExtendedQuote,awaitingSessionQuote} from './data/quotes.mjs';
import {FocusTabs,SetupControls,RetestPanel} from './RetestDesk';
import {SetupExplanation} from './SetupExplanation';
import {useRetestScan} from './useRetestScan';
import ChartGrid,{GridDetail} from './ChartGrid';
import {gridSettings} from './data/chart-grid.mjs';
import {chartableEntry} from './data/instruments.mjs';
import {CompanyDetail} from './CompanyDetail';
import {LevelSetup} from './LevelSetup';
const LevelsView=lazyPage(()=>import('./LevelsView').then(m=>({default:m.LevelsView})));
import {importLevelList} from './data/level-history.mjs';
import {LEVEL_LISTINGS,levelDestination} from './data/level-listings.mjs';
import {WATCH_GROUPS, WATCH_EXCHANGES, filterWatchlist, readWatchlist, newWatchEntry, addWatchEntry, removeWatchEntry, replaceWatchlist} from './data/watchlist.mjs';
import './watchlist-activity.css';
import {WatchlistSectors} from './WatchlistSectors';
import {SECTOR_ETF_KEYS} from './data/sector-etfs.mjs';
const WatchlistPage=lazyPage(pages.watchlist);
const SettingsWatchlist=lazyPage(()=>import('./SettingsWatchlist').then(m=>({default:m.SettingsWatchlist})));
import {DrawingProvider} from './ChartDrawings';
import {ChartSettingsProvider,ChartHeader,ChartLevels,useSavedTimeframe} from './ChartSettings';

const sections = [{id:'overview',title:'Overview',icon:SquaresFour},{id:'options',title:'Options Chain',icon:Table},{id:'options/flow',title:'Options Flow',icon:Table},{id:'markets',title:'Markets',icon:CalendarBlank},{id:'portfolio',title:'Portfolio Manager',icon:Briefcase},{id:'journal',title:'Journal',icon:Notebook},{id:'ask',title:'Ask DESK',icon:ChatCircleText},{id:'sentiment',title:'Fear & Greed',icon:Gauge},{id:'settings',title:'Settings',icon:Gear}];
const currentRoute=()=>canonicalRoute(window.location.hash.slice(1));
const groupLabels = { STOCKS: 'Stocks', 'DEPOSITARY RECEIPT': 'Depositary receipts', FUND: 'Funds', FUTURES: 'Futures', CRYPTO: 'Crypto' };
function Status({ text, tone }) { return <span className={`status ${tone || toneFor(text)}`}>{text}</span>; }
function Empty({ title, children, icon: Icon = MagnifyingGlass }) { return <div className="empty"><Icon size={30} weight="light" /><h3>{title}</h3><p>{children}</p></div>; }
export function App() {
  const workspace=useWorkspace();
  if(!workspace.data) return <div className="workspace-loading"><ChartBar size={36} weight="fill"/><h1>Trading Desk</h1><p>{workspace.status==='loading'?'Loading your saved workspace…':workspace.error}</p>{workspace.status!=='loading'&&<button className="button primary" onClick={workspace.retry}>Retry connection</button>}</div>;
  if(location.hash.startsWith('#chart-window?')){
    const params=new URLSearchParams(location.hash.split('?')[1]),key=params.get('symbol'),interval=params.get('interval');
    try{validateChartScope({[key+'|'+interval]:[]});}
    catch{return <p>Invalid chart or timeframe.</p>;}
    return <DisplayTimeProvider workspace={workspace}><React.Suspense fallback={<p>Loading independent chart…</p>}>
      <DetachedChart marketKey={key} interval={interval} initial={workspace.data}/>
    </React.Suspense></DisplayTimeProvider>;
  }
  return <DisplayTimeProvider workspace={workspace}><ChartSettingsProvider workspace={workspace}><DrawingProvider workspace={workspace}><RecentProvider><SessionDesk workspace={workspace}/></RecentProvider></DrawingProvider></ChartSettingsProvider></DisplayTimeProvider>;
}
function SessionDesk({workspace}) {
  const {quoteStamp,zoneLabel,settings:displayTime}=useDisplayTime();
  const recent=useRecent();
  const [route, setRoute] = useState(()=>startPage()||currentRoute());
  const section=routeView(route),group=routeGroup(route),category=settingsCategory(route),watchlistOpen=section==='watchlist'||section==='settings'&&category==='watchlist';
  useDeskScroll(section);
  useEffect(()=>{
    if(route.startsWith('journal/reports'))recent.visit('Page-journal/reports');
    if(route==='portfolio/insights/reports')recent.visit('Page-portfolio/insights/reports');
  },[route,recent]);
  const [focused,setFocused]=useState(false);
  useEffect(()=>setFocused(false),[section]);
  useEffect(()=>{
    if(!focused)return;
    function exit(e){
      if(e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('dialog[open],[aria-modal=true]')&&
        !e.target.closest('input,textarea,select,[contenteditable=true]'))setFocused(false);
    }
    window.addEventListener('keydown',exit);
    return ()=>window.removeEventListener('keydown',exit);
  },[focused]);
  const primaryGroups=useNavigationGroups();
  const railKey='trading-desk.rail-collapsed.v1';
  const [collapsed,setCollapsed]=useState(()=>readView(railKey)===true);
  const [density,setDensity]=useDensity();
  const compact=density!=='comfortable';
  const focusButton=<><button className="icon-button desk-focus-button" aria-pressed={focused}
    title={focused?'Exit focus mode (Esc)':'Focus mode'} aria-label={focused?'Exit focus mode':'Focus mode'}
    onClick={()=>setFocused(!focused)}>
    {focused?<ArrowsIn size={20}/>:<ArrowsOut size={20}/>}
  </button><button className="icon-button desk-focus-button" title="Compact mode" aria-label="Compact mode" aria-pressed={compact}
    onClick={()=>setDensity(compact?'comfortable':'compact')}><Rows size={20}/></button>{section==='overview'&&!focused&&<MonitorMode/>}</>;
  const [conflictDismissed,setConflictDismissed]=useState(false);
  useEffect(()=>{if(workspace.status!=='conflict')setConflictDismissed(false);},[workspace.status]);
  const saveNeedsAttention=workspace.status==='error'||workspace.status==='conflict';
  const showSaveFooter=section!=='settings'||category!=='workspace'||saveNeedsAttention;
  const {user,signOut}=useAuth();
  const [logoutBusy,setLogoutBusy]=useState(false),[logoutError,setLogoutError]=useState('');
  async function logout(){
    if(logoutBusy)return;
    if(workspace.status!=='saved'&&!confirm('There are unsaved changes. Log out and discard those unsaved changes?'))return;
    setLogoutBusy(true);setLogoutError('');
    try{await signOut();}catch(error){setLogoutError(error.message);setLogoutBusy(false);}
  }
  const {levelText,levelSourceDates,watchText,plans,preferences,manualSentiment}=workspace.data;
  const {symbol:primarySymbol}=preferences;
  const focus=preferences.focus||primarySymbol,customKey=preferences.customSymbol||'',setupInterval=preferences.setupInterval||'2m';
  const sheet=useMemo(()=>parseLevels(levelText,levelSourceDates),[levelText,levelSourceDates]);
  const watchlist=useMemo(()=>readWatchlist(watchText),[watchText]);
  const setFocus=focus=>workspace.update(current=>({...current,preferences:{...current.preferences,focus,...(['QQQ','SPY'].includes(focus)?{symbol:focus}:{})}}));
  const setCustom=customSymbol=>workspace.update(current=>({...current,preferences:{...current.preferences,customSymbol,focus:'custom'}}));
  function openCustomListing(id){
    setCustom(id);
    setDialog(null);
    navigate('overview');
  }
  const gridConfig=gridSettings(preferences.chartGrid);
  const gridActive=focus==='hot'&&gridConfig.view==='grid';
  const setGridConfig=change=>workspace.update(current=>({...current,preferences:{...current.preferences,chartGrid:{...gridSettings(current.preferences.chartGrid),...change}}}));
  const setSetupInterval=setupInterval=>workspace.update(current=>({...current,preferences:{...current.preferences,setupInterval}}));
  const setPlans=change=>workspace.update(current=>({...current,plans:typeof change==='function'?change(current.plans):change}));
  const setManual=manualSentiment=>workspace.update({manualSentiment});
  const [dialog, setDialog] = useState(null);
  const briefSource=useRef(null);
  const [tracked,track]=useActiveTrade();
  const [flowEvents,setFlowEvents]=useState([]);
  const flowView=route==='options/flow';
  const railGroup=flowView?route:group;
  const optionListing=flowView?'':route.slice(8);
  const [newsDraft,setNewsDraft]=useState(null);
  const [contractDraft,setContractDraft]=useState(null);
  useEffect(()=>{if(section!=='ask'){setContractDraft(null);setNewsDraft(null);}},[section]);
  const chainActions=useRef(null),pendingContract=useRef(null);
  const levelAlerts=useLevelAlerts();
  const dashboard=useDashboardLayout();
  const [arrangement,arrange]=useState(null);
  useEffect(()=>{arrange(null);},[section,focused]);
  function saveDashboard(rows){
    if(!rows.find(r=>r.id==='chart').visible)setOrderFlowSymbol(null);
    if(!dashboard.save(rows))setToast('Storage unavailable. Layout applies until reload.');
    arrange(null);
    setDialog(null);
  }
  const recapButton=<button className="button secondary" onClick={()=>setDialog('day-recap')}>Day recap</button>;
  const [draftLevels,setDraftLevels]=useState('');
  useEffect(()=>{if(!user.mfaEnabled)navigate('settings/account');},[]);
  const notifications=usePortfolioNotifications();
  const setupAlerts=useDeskSetupAlerts();
  const push=useDevicePush(dialog==='inbox');
  useDelivery(setupAlerts.feed,push.ready);
  useEffect(()=>{if(import.meta.env.PROD&&navigator.serviceWorker)navigator.serviceWorker.register("/desk-worker.js").catch(()=>{});},[]);
  const [toast, setToast] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const sidebarRef=useRef(null),menuTrigger=useRef(null);
  function openMenu(event){
    // Safari may leave focus on the previous control when a button is clicked.
    menuTrigger.current=event?.currentTarget||document.activeElement;
    setMenuOpen(true);
  }
  const [chatHistoryHost,setChatHistoryHost]=useState(null);
  const [desktop,setDesktop]=useState(()=>window.innerWidth>950);
  useEffect(()=>{
    const media=window.matchMedia('(min-width:951px)');
    const changed=()=>{setDesktop(media.matches);setMenuOpen(false);};
    media.addEventListener('change',changed);
    return ()=>media.removeEventListener('change',changed);
  },[]);
  useEffect(()=>{
    if(!menuOpen)return;
    const trigger=menuTrigger.current,previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    const items=()=>[...sidebarRef.current.querySelectorAll('button:enabled,a[href]')].filter(node=>node.getBoundingClientRect().height>0);
    items()[0]?.focus();
    const onKey=event=>{
      if(event.key==='Escape'){event.preventDefault();setMenuOpen(false);}
      if(event.key==='Tab'){
        const list=items(),first=list[0],last=list.at(-1);
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    };
    document.addEventListener('keydown',onKey);
    return()=>{document.body.style.overflow=previous;document.removeEventListener('keydown',onKey);if(trigger?.isConnected)trigger.focus({preventScroll:true});};
  },[menuOpen]);
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [chatFrame,setChatFrame]=useState(null);
  function setupChart(setup){
    const entry=watchlist.find(item=>item.id===setup.listingId)||LEVEL_LISTINGS[setup.symbol];
    if(!entry||entry.id!==setup.listingId||!chartableEntry(entry))return null;
    return <button className="text-button" onClick={()=>{
      setSelectedEntry(entry);
      setChatFrame(setup.timeframe);
      setDialog('grid-chart');
    }}>Open {entry.symbol} chart <ArrowUpRight size={15}/></button>;
  }
  const [selectedLevel,setSelectedLevel]=useState(null);
  const [levelView,setLevelView]=useState(null);
  const viewedSheet=levelView?.historical?levelView.sheet:sheet;
  const [removedEntry,setRemovedEntry]=useState(null);
  const removeSymbol=entry=>{setRemovedEntry({entry,index:watchlist.findIndex(item=>item.id===entry.id)});workspace.update(current=>removeWatchEntry(current,entry.id));};
  const undoRemove=()=>{if(!removedEntry)return;workspace.update(current=>readWatchlist(current.watchText).some(entry=>entry.id===removedEntry.entry.id)?current:addWatchEntry(current,removedEntry.entry,removedEntry.index));setRemovedEntry(null);};
  const addSymbol=entry=>{workspace.update(current=>addWatchEntry(current,entry));setDialog(null);setToast(`${entry.id} added to your watchlist.`);};
  const briefing = useBriefing({manual:manualSentiment,setManual,section,searchOpen:dialog==='commands',connectionsOpen:section==='settings'&&category==='connections'});
  const customEntry=watchlist.find(e=>e.id===customKey&&chartableEntry(e));
  const contextGroups=useMemo(()=>marketGroups(watchlist),[watchlist]);
  const scan=useRetestScan(watchlist,sheet,setupInterval,customKey,section==='overview'||section==='watchlist');
  const selectedStock=focus==='hot'?scan.top?.entry:focus==='custom'?customEntry:null;
  const symbol=['QQQ','SPY'].includes(focus)?focus:selectedStock?.symbol;
  const [orderFlowSymbol,setOrderFlowSymbol]=useState(null);
  const orderFlowButton=useRef(null);
  function closeOrderFlow(){setOrderFlowSymbol(null);orderFlowButton.current?.focus();}
  const marketKey=['QQQ','SPY'].includes(focus)?focus:selectedStock?quoteKey(selectedStock):null;
  const extra=selectedStock&&!['SPY','QQQ'].includes(symbol)?selectedStock:null;
  const walls=useOptionWalls(section==='overview',extra);
  const [timeframe,setTimeframe]=useSavedTimeframe(marketKey,{primary:true});
  const lastOverviewChart=useRef(null);
  useEffect(()=>{
    if(section==='overview'&&marketKey&&!gridActive)lastOverviewChart.current={key:marketKey,frame:timeframe};
  },[section,marketKey,timeframe,gridActive]);
  const [macroSymbol,setMacroSymbol]=useState('NQ');
  const [watchlistView,setWatchlistView]=useState('movers');
  const [sectorBasis,setSectorBasis]=useState('stocks');
  const sectorsOpen=section==='overview'&&watchlistView==='sectors';
  const quoteDialog=['instrument','level-setup','macro-chart'].includes(dialog);
  const quotesActive=watchlistOpen||quoteDialog||!['options','insights','activity','portfolio','transfers','settings','journal','review','earnings','sentiment','levels','briefing','daily-briefing','ask'].includes(section);
  const quotes=useMarketQuotes(watchlist,watchlistOpen||section==='overview'||section==='markets',[
    ['overview','markets'].includes(section)?'VXN':null,marketKey,quoteDialog?selectedEntry?.id:null,dialog==='macro-chart'?macroSymbol:null,
    ...contextGroups.flatMap(group=>group.items.map(item=>item.key)),
    ...(sectorsOpen&&sectorBasis==='etfs'?SECTOR_ETF_KEYS:[]),
  ],quotesActive,true,{view:sectorsOpen?'sectors':section==='overview'?'overview':undefined});
  const breadth=useBreadthHistory(watchlist,quotes,watchlistOpen||section==='overview'||section==='markets');
  const preferLiveChart=timeframe==='2m'&&['SPY','QQQ'].includes(marketKey);
  const chart=useMarketChart(marketKey,timeframe,section==='overview'&&!gridActive,preferLiveChart?5000:60000,{view:preferLiveChart?'overview':undefined,preload:focused||dashboard.layout.some(row=>row.id==='chart'&&row.visible)});
  const quoteResult=quotes[marketKey],quote=quoteResult?.quote;
  const ibkrChart=chart.provider==='IBKR';
  const setup=scan.byKey[marketKey]||{stage:scan.status==='loading'?'loading':symbol?'no-levels':'waiting-break',timeframe:setupInterval};
  const [planSnapshot,setPlanSnapshot]=useState(null);
  const macro=CONTEXT_INSTRUMENTS;
  const qqqRoles=useZoneRoles(sheet.instruments.QQQ,sheet.date,undefined,section==='overview'||watchlistOpen),spyRoles=useZoneRoles(sheet.instruments.SPY,sheet.date,undefined,section==='overview'||watchlistOpen);
  const stockRoles=useZoneRoles(selectedStock?matchingInstrument(selectedStock,sheet):null,sheet.date,marketKey,section==='overview');
  const roles=focus==='QQQ'?qqqRoles:focus==='SPY'?spyRoles:stockRoles;
  const currentSheet={...sheet,instruments:{...sheet.instruments,...(qqqRoles.instrument?{QQQ:qqqRoles.instrument}:{}),...(spyRoles.instrument?{SPY:spyRoles.instrument}:{})}};
  const instrument = roles.instrument;
  const sourceDate=instrument?.sourceDate||sheet.date;
  const matchedDate=!!quote&&sourceDate===quote.sessionDate;
  const validInstrument = instrument && !instrument.futures;
  const context = matchedDate && validInstrument && quoteResult.status==='ok' && (roles.status==='ok'||isExtendedQuote(quote)) ? locate(quote.price, instrument) : null;
  const startPlan=()=>{
    const timeframe=setup.timeframe==='source'||!setup.timeframe
      ? (setupInterval==='source'?LEVEL_FRAMES[instrument?.timeframe]:setupInterval) : setup.timeframe;
    setPlanSnapshot({symbol,marketKey,setup:{...setup,timeframe},quote,context:setup.zone?{...context,zone:setup.zone}:context});
    setDialog('plan');
  };
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 5000); return () => clearTimeout(timer); }, [toast]);
  // In-app navigation is handled synchronously. Its later hashchange must
  // not close a newly opened dialog or run the unsaved-work guard twice.
  const localChanges=useRef([]);
  useEffect(() => {
    const canonicalize=()=>{const next=currentRoute();if(window.location.hash.slice(1)!==next)window.history.replaceState(window.history.state,'','#'+next);};
    if(!window.location.hash)window.history.replaceState(window.history.state,'','#'+route);
    else canonicalize();
    const syncSection = event => {
      const index=localChanges.current.findIndex(change=>change.oldURL===event.oldURL&&change.newURL===event.newURL);
      if(index!==-1){
        localChanges.current.splice(index,1);
        return;
      }
      if(!window.dispatchEvent(new Event('desk:before-navigation',{cancelable:true}))){
        window.history.pushState(window.history.state,'',event.oldURL);return;
      }
      canonicalize(); setRoute(currentRoute()); setMenuOpen(false); setDialog(null); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', syncSection);
    return () => window.removeEventListener('hashchange', syncSection);
  }, []);
  const navigate = destination => { const next=canonicalRoute(destination);
    if(next!==currentRoute()&&!window.dispatchEvent(new Event('desk:before-navigation',{cancelable:true})))return false;
    const oldURL=window.location.href;
    window.location.hash=next;
    if(window.location.href!==oldURL){
      localChanges.current.push({oldURL,newURL:window.location.href});
      setDialog(null);
    }
    setRoute(next); setMenuOpen(false); window.scrollTo(0, 0);
  };
  const shortcut=useDeskShortcuts(navigate,setDialog);
  const inspect = entry => { recent.visit('Chart-'+entry.id);setSelectedEntry(entry); setDialog('instrument'); };
  function chooseCommand(item){
    setDialog(null);
    if(item.id&&item.kind!=='Holding')recent.visit(item.id);
    if(item.contract){
      if(chainActions.current)chainActions.current.open(item.contract);
      else if(navigate('options/'+item.contract.marketKey)!==false)pendingContract.current=item.contract;
    }else if(item.kind==='Chain'&&chainActions.current)chainActions.current.open({marketKey:item.route.slice(8)});
    else if(item.route)navigate(item.route);
    else if(item.dialog)setDialog(item.dialog);
    else if(item.macro){setLevelView(null);setMacroSymbol(item.macro);setDialog('macro-chart');}
    else if(item.entry)inspect(item.entry);
  }
  const openLevelSetup=entry=>{setSelectedEntry(entry);setDialog('level-setup');};
  const openLevel=(item,selectedSheet,historical)=>{
    setLevelView({sheet:selectedSheet,historical});
    const target=levelDestination(item,watchlist);setSelectedLevel(item);
    if(target.kind==='chart'){setMacroSymbol(item.symbol);setDialog('macro-chart');}
    else if(target.kind==='setup')openLevelSetup(target.entry);
    else if(target.kind==='details'&&!historical)inspect(target.entry);
    else setDialog('level-link');
  };
  const marketContext=<MarketGroups groups={contextGroups} quotes={quotes} onOpen={(group,item)=>{
    setLevelView(null);
    if(group==='funds'||!macro.some(([key])=>key===item.key)){inspect(item.entry);return;}
    setMacroSymbol(item.key);setDialog('macro-chart');
  }}/>;
  const toolbar=desktop&&section!=='ask'&&!focused;
  const accountStats=<>
        <SidebarSentiment briefing={briefing} active={section==='sentiment'} onOpen={()=>navigate('sentiment')}/>{preferences.showTradingNet!==false&&<TransfersNet onOpen={()=>navigate('settings/transfers')}/>}
        <SidebarRisk visible={preferences.showTradingNet!==false}
          onOpen={()=>{setMenuOpen(false);setDialog('day-risk');}}/>
  </>;
  const topic=watchlistOpen?'watchlist':group;
  const pageContext={
    overview:{title:'Overview · '+(symbol||primarySymbol)+' · '+timeframe,question:'Review the current '+(symbol||primarySymbol)+' chart on '+timeframe+' and my saved levels.'},
    journal:{title:'Journal',question:route.includes('/strategy')?'Review my strategy history and skipped setups.':'Show my trades today and the journal checks I recorded.'},
    watchlist:{title:'Watchlist',question:'Show my watchlist and its latest available prices.'},
    portfolio:{title:'Portfolio',question:'Summarize my saved portfolio holdings and available account snapshots.'}
  }[topic];
  const floatingButton=pageContext&&<FloatingDesk key={topic} context={{...pageContext,topic}} marketKey={marketKey||primarySymbol} frame={timeframe}
    desk={{sheet,setupChart,setupAlerts,setupInterval,openClock:()=>setDialog('market-hours'),onReviewLevels:text=>{setDraftLevels(text);setDialog('import');}}}/>;
  const invalidations=useSetupLosses(setupAlerts.feed,briefing.now);
  const inboxButton=<InboxButton flowCount={flowEvents.length} warning={push.problem} onClick={()=>setDialog('inbox')} losses={section==='options'?invalidations.losses.length:0}/>;
  const searchButton=<button className="desk-search-button" title="Search Trading Desk" aria-label={shortcut.hint?'Search '+shortcut.hint+' · Search Trading Desk':'Search Trading Desk'} aria-keyshortcuts={shortcut.aria}
    onClick={()=>{setMenuOpen(false);setDialog('commands');}}><MagnifyingGlass size={19}/><span>Search </span>{shortcut.hint&&<kbd aria-hidden="true">{shortcut.hint}</kbd>}</button>;
  return <RiskProvider trades={workspace.data.journal?.trades}><RangeContext.Provider value={setupAlerts}><IbkrStatusProvider active={section==='overview'||watchlistOpen} connectionsOpen={section==='settings'&&category==='connections'}>
    <LevelAlerts enabled={levelAlerts.enabled&&['overview','options'].includes(section)} sheet={sheet} watchlist={watchlist}
      quotes={quotes} options={section==='options'} roles={{QQQ:qqqRoles,SPY:spyRoles}}>
    <div className="app-shell" data-collapsed={desktop&&collapsed||undefined} data-section={section} data-focus={focused||undefined} data-density={density} data-compact={compact||undefined}>
    {desktop&&!focused&&<DeskRail groups={primaryGroups} collapsed={collapsed} toggle={()=>{writeView(railKey,!collapsed);setCollapsed(!collapsed);}} inactive={menuOpen} group={railGroup} section={section} watchlistOpen={watchlistOpen}
      search={<div className="rail-tools">{searchButton}{floatingButton}{inboxButton}</div>} historyRef={setChatHistoryHost} navigate={navigate} openMenu={openMenu}
      alerts={setupAlerts.feed?.unread} portfolioAlerts={notifications.feed?.unread}/>}
    <aside ref={sidebarRef} id="desk-navigation" role={menuOpen?'dialog':undefined} aria-modal={menuOpen||undefined} aria-label="Navigation" className={`sidebar ${menuOpen ? 'is-open' : ''}`}>
      <button className="icon-button drawer-close" aria-label="Close navigation menu" onClick={()=>setMenuOpen(false)}><X size={22}/></button><div className="desk-brand"><ChartBar size={30} weight="fill"/><span>Trading Desk</span></div><MarketClock onOpen={()=>{setMenuOpen(false);setDialog('market-hours');}}/>
      <IbkrIndicator onOpen={()=>navigate('settings/connections')}/>
      {searchButton}
      <nav aria-label="Main navigation">{primaryGroups.map(([name,links])=><React.Fragment key={name}>
        <h2 className="drawer-group">{name}</h2>
        {links.map(([id,label,Icon,title=label])=>{
          const active=activeDestination(railGroup,section,watchlistOpen)===id;
          const count=id==='portfolio'?notifications.feed?.unread:id==='ask'&&!active?setupAlerts.feed?.unread:0;
          return <button key={id} aria-label={title} title={title} className={`nav-item ${active?'active':''}`}
            onClick={()=>navigate(id)} aria-current={active?'page':undefined}>
            <Icon size={22} weight={active?'regular':'light'}/><span>{label}</span>
            {count>0&&<span className="pa-badge" aria-label={`${count} unread alerts`}>{count>99?'99+':count}</span>}
          </button>;
        })}
      </React.Fragment>)}</nav>
      <div className="sidebar-account-area">
        {!toolbar&&accountStats}
        <div className="sidebar-profile">
          <PrivateDesk tracked={tracked} closeMenu={()=>setMenuOpen(false)}/>
          <AppearanceSwitch/>
          <button className={`nav-item sidebar-settings ${section==='settings'?'active':''}`} aria-label="Settings" title="Settings" aria-current={section==='settings'?'page':undefined} onClick={()=>navigate('settings')}><Gear size={22}/><span>Settings</span></button>
          <button className="nav-item sidebar-account" aria-label="Account & security" title="Account & security" onClick={()=>navigate('settings/account')}><UserCircle size={20}/><span>{user.username}</span></button>
          <button className="sidebar-logout" aria-label="Log out" title="Log out" disabled={logoutBusy} onClick={logout}><SignOut size={19}/><span>{logoutBusy?'Logging out…':'Log out'}</span></button>
          {logoutError&&<p className="sidebar-logout-error" role="alert">{logoutError}</p>}
        </div>
      </div>
    </aside>
    {menuOpen && <div className="nav-scrim" aria-hidden="true" onClick={() => setMenuOpen(false)}/>}
    <div className="main-shell" inert={menuOpen||undefined}>
      {!desktop&&!focused&&<PhoneBar navigate={navigate} group={group} section={section}/>}
      <ReturnBrief source={briefSource} sheet={sheet} alerts={setupAlerts} inbox={()=>setDialog('inbox')}/>
      {tracked&&<ActiveTrade focused={focused} briefSource={briefSource} key={tracked.key} item={tracked} track={track} watchlist={watchlist} sheet={sheet} interval={setupInterval}
        open={contract=>chooseCommand({contract})} navigate={navigate}
        ask={section==='ask'?null:snapshot=>{if(navigate('ask')!==false)setContractDraft(snapshot);}}/>}
      <header className="desk-mobile-header"><button className="icon-button" aria-label="Open navigation" aria-expanded={menuOpen} aria-controls="desk-navigation" aria-haspopup="dialog" onClick={openMenu}><List size={24}/></button><span className="desk-brand"><ChartBar size={28} weight="fill"/><span>Trading Desk</span></span>{!desktop&&floatingButton}{inboxButton}<button className="icon-button mobile-account" aria-label="Account settings" onClick={()=>navigate('settings/account')}><UserCircle size={25}/></button></header>
      {toolbar&&<div className="desk-utilities">
        <MarketClock onOpen={()=>setDialog('market-hours')}/>
        <IbkrIndicator onOpen={()=>navigate('settings/connections')}/>
        {accountStats}
      </div>}
      <MarketClock compact onOpen={()=>setDialog('market-hours')}/>
      <IbkrIndicator compact onOpen={()=>navigate('settings/connections')}/>
      <TradeContext.Provider value={{active:tracked?.key,track}}><PageNavigation.Provider value={{expanded:menuOpen,open:openMenu,sections:group==='markets'?marketTabs:group==='portfolio'?portfolioTabs:null,sectionsLabel:group==='markets'?'Markets sections':'Portfolio sections',selected:section,unread:notifications.feed?.unread||0,navigate}}><main>
        <OfflineReview workspace={workspace}/>
        <UpdateNotice/>
        {['overview','options'].includes(section)&&<RangeInbox/>}
        {section==='overview'&&<SetupLossNotice {...invalidations}/>}
        <PortfolioNotice event={notifications.notice} onOpen={()=>{navigate('activity');notifications.dismiss();}} onDismiss={notifications.dismiss}/>
        {!user.mfaEnabled&&<div className="account-security-banner"><LockKey size={17}/><span>Protect your desk with two-step verification.</span><button className="text-button" onClick={()=>navigate('settings/account')}>Set up security <CaretRight size={15}/></button></div>}

        {section === 'overview' && <>
          <PageHeader title="Overview" titleAccessory={focusButton} description="U.S. session"
            beforeNavigation={!focused&&<SessionHeader quotes={quotes} briefing={briefing} openHours={()=>setDialog('market-hours')}
              openChart={symbol=>inspect(optionListings(watchlist).get(symbol))}
              openCalendar={()=>{briefing.setCalendarPeriod('upcoming');navigate('markets/calendar');}}/>} actions={<><button className="button secondary" onClick={()=>setDialog('morning')}>Morning prep</button>{levelAlerts.button}{recapButton}<button className="button secondary" onClick={()=>setDialog('layout')}>Customize</button><button className="button secondary" onClick={()=>navigate('markets/session')}><CalendarBlank size={18}/>Daily briefing</button><button className="button primary" onClick={()=>navigate('levels')}><SlidersHorizontal size={18}/>Key levels</button></>}/>
          {!focused&&<ClosingReport now={briefing.now} trades={workspace.data.journal?.trades} onOpen={()=>setDialog('day-recap')}/>}
          {quote && instrument && !matchedDate && <div className="notice"><WarningCircle size={20}/><span>{awaitingSessionQuote(sourceDate,quote)?`Today's levels are ready. Waiting for today's ${symbol} price; the last regular-session quote is from ${formatDate(quote.sessionDate)}. No new level import is needed.`:<>{instrument.carriedForward?'Carried-forward levels':'Levels'} dated {formatDate(sourceDate)}; {symbol} quote session {formatDate(quote.sessionDate)}. The chart remains available; zone comparisons are paused until dates match.</>}</span></div>}
          {arrangement&&<div className="panel-order panel-order-save">
            <strong>Drag a panel name or use the arrows</strong>
            <button className="button" onClick={()=>arrange(null)}>Cancel changes</button>
            <button className="button primary" onClick={()=>saveDashboard(arrangement)}>Save layout</button>
          </div>}
          <DashboardLayout layout={arrangement||dashboard.layout} arrange={arrangement?arrange:null} focused={focused}>{{
            markets:<>{marketContext}<div className="session-research"><CrossMarket quotes={quotes} now={Date.now()}/><SessionConditions/><SessionGrid/><WatchBreadth watchlist={watchlist} quotes={quotes} scan={scan} now={Date.now()} interval={setupInterval}/><OpportunityBoard scan={scan} onInspect={inspect}/><DailyObjectives workspace={workspace} now={briefing.now} review={day=>navigate("review/"+day)}/></div></>,
            move:<DailyMove extra={extra} stockRoles={stockRoles} walls={walls} quotes={quotes} sheet={sheet} roles={{SPY:spyRoles,QQQ:qqqRoles}} scan={scan} interval={setupInterval}/>,
            chart:<>
          <FocusTabs focus={focus} onFocus={setFocus} quotes={quotes} qqqRoles={qqqRoles} spyRoles={spyRoles} sheet={sheet} scan={scan} customEntry={customEntry}/>
          {['custom','hot'].includes(focus)&&<SetupControls focus={focus} watchlist={watchlist} customKey={customKey} onCustom={setCustom} interval={setupInterval} onInterval={setSetupInterval} scan={scan} sheetDate={sheet.date}/>}
          {focus==='hot'&&<div className="desk-view-controls"><div className="segmented" aria-label="Top / Hot view">{[['single','Single chart'],['grid','Grid']].map(([view,label])=><button key={view} aria-pressed={gridConfig.view===view} className={gridConfig.view===view?'selected':''} onClick={()=>setGridConfig({view})}>{label}</button>)}</div></div>}
          {gridActive?<ChartGrid watchlist={watchlist} quotes={quotes} sheet={sheet} scan={scan} config={gridConfig} onChange={setGridConfig} onOpen={entry=>{setSelectedEntry(entry);setDialog('grid-chart');}}/>:<>
          <div className="market-data-caption"><span role="status">{quote?`${symbol} · ${quoteStamp(quote)} · ${quote.session||'Regular session'} ${isExtendedQuote(quote)?'price · level context only':'quote'} · ${quoteSourceLabel(quoteResult)}`:!symbol?(focus==='hot'?'No qualifying Top/Hot setup in your watchlist.':'Choose your custom stock from the watchlist.'):quoteResult?.status==='loading'?'Loading prices…':'Prices unavailable · retrying automatically'}{quoteResult?.status==='stale'&&' · Cached / old reading'}</span>
            <div className="order-flow-actions">
              <button type="button" ref={orderFlowButton} aria-expanded={!!orderFlowSymbol} aria-controls={orderFlowSymbol?'overview-order-flow':undefined}
                onClick={()=>orderFlowSymbol?closeOrderFlow():setOrderFlowSymbol(extra?.id||(['SPY','QQQ'].includes(symbol)?symbol:primarySymbol))}>Order flow <ListBullets size={15}/></button>
              <button type="button" onClick={()=>setDialog('market-data')}>Source & delays <Info size={13}/></button>
            </div>
          </div>
          <div className={`workspace-grid${orderFlowSymbol?' order-flow-open':''}`}>
            <section className="chart-panel" aria-label={`${symbol||'Stock'} chart`}><ChartHeader symbol={symbol} quote={quote} marketKey={marketKey} timeframe={timeframe} onTimeframe={setTimeframe} quoteResult={quoteResult} roles={roles}/>
              {symbol&&<SetupExplanation key={marketKey} symbol={symbol} result={setup}/>}
              {marketKey&&<div className="session-research"><SetupFrames rules={scan.profile.rules} key={marketKey} listing={marketKey} day={sheet.date} selected={setup}
                instrument={selectedStock?matchingInstrument(selectedStock,sheet):sheet.instruments[marketKey]}/>
                <ExtendedCandles listing={marketKey} timeframe={timeframe} now={briefing.now}/></div>}
              {walls[marketKey]&&<WallBar view={walls[marketKey]}/>}
              <ChartLevels scope={`${marketKey}|${timeframe}`} instrument={instrument} date={sheet.date} roles={roles} quoteDate={quote?.sessionDate} onTradingView={()=>setDialog('tradingview')}/>
              {chart.candles?.length ? <PriceChart events={{briefing,entry:selectedStock,journal:workspace.data.journal,broker:workspace.ibkrReview.current}} setup={setup} observedAt={chart.status==='ok'?chart.quote?.observedAt:null} walls={walls[marketKey]?.lines} symbol={symbol} drawingKey={marketKey} instrument={validInstrument?instrument:null} timeframe={timeframe} candles={chart.candles} price={quote?.price} indicators={chart.indicators} source={ibkrChart?'IBKR':'Yahoo Finance'}/> : <Empty icon={Clock} title={!symbol?(focus==='hot'?'No qualifying setup':'Choose a watchlist stock'):chart.status==='loading'?'Loading chart…':'Chart unavailable'}>{!symbol?(focus==='hot'?'The automatic scan waits for your break-and-retest rules and indicator alignment. Open Scan details to see each stock’s status.':'Use the Watchlist stock selector above.'):chart.status==='loading'?'Fetching actual regular-session candles.':chart.message}</Empty>}
              <div className="chart-footnote"><span>{chart.status==='stale'?'Cached / old history · ':''}{ibkrChart?'IBKR candles · Yahoo daily indicators':timeframe==='4h'?'Yahoo history · 4h from hourly bars':chart.liveFallback?'Yahoo history · fallback':'Yahoo history'}</span><span>Regular session · partial bars marked</span></div>
            </section>
            {orderFlowSymbol&&<IbkrOrderFlow extra={extra} symbol={orderFlowSymbol.includes(':')?extra?.id||primarySymbol:orderFlowSymbol} onSymbol={setOrderFlowSymbol} onClose={closeOrderFlow}/>}
          </div>
          </>}
            </>,
            setup:<div className="overview-setup">{!['custom','hot'].includes(focus)&&<SetupControls focus={focus} watchlist={watchlist} customKey={customKey} onCustom={setCustom} interval={setupInterval} onInterval={setSetupInterval} scan={scan} sheetDate={sheet.date}/>}<RetestPanel symbol={symbol} result={setup} canPlan={!!context&&!!(context.supply||context.demand||setup.zone)} onPlan={startPlan}/></div>,
            briefing:<section className="overview-briefing" aria-label="Session briefing"><h2>Session briefing</h2><BriefingStrip briefing={briefing} watchlist={watchlist} onOpen={() => navigate('briefing')} onNews={() => navigate('news')} onEarnings={()=>navigate('earnings')} onSentiment={()=>navigate('sentiment')}/></section>,
            watch:<WatchlistActivity count={Number((arrangement||dashboard.layout).find(p=>p.id==='watch').size)} watchlist={watchlist} sheet={currentSheet} quotes={quotes} now={briefing.now} view={watchlistView} onView={setWatchlistView} sectorBasis={sectorBasis} onSectorBasis={setSectorBasis} onInspect={inspect} onViewAll={() => navigate('watchlist')}/>
          }}</DashboardLayout>
        </>}
        <MarketReminders briefing={briefing} watchlist={watchlist}/>
        {section==='markets'&&<React.Suspense fallback={<p>Loading markets…</p>}><MarketsHome {...{marketContext,quotes,briefing,watchlist,breadth}}/></React.Suspense>}
        {section === 'briefing' && <EconomicCalendar briefing={briefing}/>}
        {section === 'options' && <React.Suspense fallback={<p role="status">Loading options…</p>}><OptionsChain focused={focused} desk={{briefSource,track,tracked,sheet,setupChart,setupAlerts,setupInterval,openClock:()=>setDialog('market-hours'),onReviewLevels:text=>{setDraftLevels(text);setDialog('import');}}} askContract={snapshot=>{if(navigate('ask')!==false)setContractDraft(snapshot);}} setupAlerts={setupAlerts} flowView={flowView} switchView={next=>navigate(next?'options/flow':'options')} notifyFlow={setFlowEvents} key={optionListing} actions={chainActions} pending={pendingContract} calendar={briefing.calendar} onCalendar={()=>{briefing.setCalendarPeriod('upcoming');navigate('briefing');}} alertButton={levelAlerts.button} recapButton={recapButton} focusButton={focusButton} watchlist={watchlist} explicit={optionListing} primary={optionListing||extra?.id||primarySymbol} sheet={sheet} interval={setupInterval}/></React.Suspense>}
        {section === 'daily-briefing' && <DailyBriefing sheet={sheet} archives={workspace.data.levelHistory} primarySymbol={primarySymbol}/>}
        {section === 'ask' && <AskDeskPage openContract={contract=>chooseCommand({contract})} newsDraft={newsDraft} alertsRequested={route==="ask/alerts"} sheet={sheet} contractDraft={contractDraft} setupChart={setupChart} historyHost={desktop&&!collapsed?chatHistoryHost:null} openClock={()=>setDialog('market-hours')}
          setupInterval={setupInterval} chartView={marketKey?{key:marketKey,frame:timeframe}:lastOverviewChart.current} setupAlerts={setupAlerts} onReviewLevels={text=>{setDraftLevels(text);setDialog('import');}}/>}
        {section === 'portfolio' && <React.Suspense fallback={<p role="status">Loading portfolios…</p>}><PortfolioManager onUseCustom={openCustomListing} route={route} onNavigate={navigate} sheet={sheet} watchlist={watchlist} setupInterval={setupInterval}/></React.Suspense>}
        {section === 'insights' && <React.Suspense fallback={<p role="status">Loading insights…</p>}><PortfolioInsights watchlist={watchlist} tab={['alerts','reports','monitor','allocation','performance','calendar','annual'].includes(route.split('/')[2])?route.split('/')[2]:'exposure'} onTab={tab=>navigate(`insights/${tab}`)} onJournal={()=>navigate('journal/broker')}/></React.Suspense>}
        {section === 'activity' && <React.Suspense fallback={<p role="status">Loading activity…</p>}><PortfolioActivity notifications={notifications} watchlist={watchlist}/></React.Suspense>}
        {section === 'sentiment' && <React.Suspense fallback={<p role="status">Loading sentiment…</p>}><SentimentPage briefing={briefing} onSettings={()=>navigate('settings/connections/cnn')}/></React.Suspense>}
        {section === 'earnings' && <React.Suspense fallback={<p role="status">Loading earnings…</p>}><EarningsPage watchlist={watchlist} sheet={sheet} now={briefing.now} onInspect={inspect} onLevels={item=>openLevel(item,sheet,false)} onBoard={()=>navigate('levels')}/></React.Suspense>}
        {section === 'journal' && <React.Suspense fallback={<p role="status">Loading trade journal…</p>}><TradeJournal workspace={workspace} tab={journalRouteTab(route,workspace.data)} tradeId={route.split('/')[1]==='review'?undefined:route.split('/')[2]} reviewDay={route.split('/')[2]} onReviewDay={day=>navigate(`journal/review/${day}`)} onTab={tab=>navigate(`journal/${tab}`)} onClearTrade={()=>navigate('journal/'+journalRouteTab(route,workspace.data))} onNewPlan={()=>navigate('overview')} onReview={day=>navigate(day?`review/${day}`:'review')}/></React.Suspense>}
        {section==='watchlist'&&<React.Suspense fallback={<p>Loading watchlist…</p>}><WatchlistPage watchlist={watchlist} sheet={currentSheet} quotes={quotes} scan={scan} onInspect={inspect} manage={()=>navigate('settings/watchlist')}/></React.Suspense>}
        {section === 'settings' && <React.Suspense fallback={<p role="status">Loading settings…</p>}><SettingsPage dashboard={dashboard} briefing={briefing} connectionSettingsOpen={route==='settings/connections/cnn'} onConnectionSettings={open=>navigate(open?'settings/connections/cnn':'settings/connections')} transfersContent={<React.Suspense fallback={<p role="status">Loading transfers…</p>}><TransfersPage trades={workspace.data.journal?.trades}/></React.Suspense>} category={category} watchlistContent={<SettingsWatchlist watchlist={watchlist} sheet={currentSheet} quotes={quotes} onInspect={inspect} onImport={() => setDialog('watch-import')} onAdd={()=>setDialog('watch-add')} onRemove={removeSymbol} removedEntry={removedEntry} onUndoRemove={undoRemove} onDismissRemove={()=>setRemovedEntry(null)}/>} workspace={workspace}/></React.Suspense>}
        {section === 'news' && <React.Suspense fallback={<p role="status">Loading headlines…</p>}><NewsPage tracked={tracked?.symbol} ask={article=>{if(navigate('ask')!==false)setNewsDraft(article);}} watchlist={watchlist} marketFeed={briefing.news} quotes={quotes} onOpenMarket={symbol=>{setLevelView(null);setMacroSymbol(symbol);setDialog('macro-chart');}}/></React.Suspense>}
        {section === 'levels' && <React.Suspense fallback={<p role="status">Loading levels…</p>}><LevelsView workspace={workspace.data} watchlist={watchlist} onImport={() => setDialog('import')} onSelect={openLevel} onBack={()=>navigate('overview')}/ ></React.Suspense>}

        {showSaveFooter&&<div className={`workspace-save-status ${saveNeedsAttention?'needs-attention':''}`} role="status" aria-live="polite">
          <span>{workspace.status==='saved'?'Workspace saved':workspace.status==='saving'?'Saving workspace…':workspace.status==='pending'?'Unsaved changes…':workspace.error}</span>
          <div>{workspace.status==='error'&&<><button onClick={workspace.retry}>Retry save</button><button onClick={workspace.reload}>Load saved version</button></>}
            {workspace.status==='conflict'&&<button onClick={()=>setConflictDismissed(false)}>Review save conflict</button>}
            <button onClick={workspace.backup}><DownloadSimple size={14}/>Back up workspace</button>
          </div>
        </div>}
        <footer className="app-footer"><span>TRADING DESK <span className="footer-separator">/</span> EARLY ACCESS</span><span>IBKR · Yahoo Finance · Bitstamp · U.S. Treasury</span></footer>
      </main></PageNavigation.Provider></TradeContext.Provider>
    </div>
      {dialog==='inbox'&&<DeskInbox flowEvents={flowEvents} clearFlow={()=>setFlowEvents([])} invalidations={section==='options'?invalidations:null} push={push} watchlist={watchlist} openContract={contract=>chooseCommand({contract})} setup={setupAlerts} portfolio={notifications} onClose={()=>setDialog(null)} navigate={route=>{
        if(route==='markets/calendar')briefing.setCalendarPeriod('upcoming');
        navigate(route);
      }}/>}
      {dialog==='commands'&&<CommandPalette news={briefing.news} sections={sections} watchlist={watchlist} trades={workspace.data.journal?.trades}
        chain={chainActions} onChoose={chooseCommand} onClose={()=>setDialog(null)}/>}
      {dialog === 'grid-chart' && selectedEntry && <Modal title={`${selectedEntry.symbol} chart`} subtitle={`${selectedEntry.exchange} · full chart and saved drawing tools`} onClose={()=>setDialog(null)} wide className="market-chart-modal"><GridDetail entry={selectedEntry} sheet={sheet} interval={section==='ask'?chatFrame:gridConfig.interval} setup={section!=='ask'&&scan.byKey[quoteKey(selectedEntry)]}/></Modal>}
      {dialog === 'macro-chart' && <Modal title={CONTEXT_TITLES[macroSymbol]||macroSymbol} onClose={()=>setDialog(null)} wide className={`market-chart-modal context-market-modal${macroSymbol==='US2Y'?' treasury-chart-modal':''}`}><MarketContextChart symbol={macroSymbol} quotes={quotes} sheet={viewedSheet} historical={!!levelView?.historical} onSelect={setMacroSymbol}/></Modal>}
    {dialog === 'level-setup' && selectedEntry && <Modal title={`${selectedEntry.symbol} ${levelView?.historical?'historical levels':'setup'}`} subtitle={levelView?.historical?`Saved list · ${formatDate(viewedSheet.date)}`:"Your levels, chart and break & retest checks"} onClose={()=>setDialog(null)} wide className="level-setup-modal"><LevelSetup key={selectedEntry.id} entry={selectedEntry} sheet={viewedSheet} historical={!!levelView?.historical} result={listingQuote(selectedEntry,quotes)} initialInterval={setupInterval} onPlan={snapshot=>{setPlanSnapshot(snapshot);setDialog('plan');}}/></Modal>}
    {dialog === 'level-link' && selectedLevel && <LevelLinkDialog instrument={selectedLevel} destination={levelDestination(selectedLevel,watchlist)} historical={!!levelView?.historical} onChoose={openLevelSetup} onAdd={()=>setDialog('level-add')} onClose={()=>setDialog(null)}/>}
    {dialog === 'level-add' && selectedLevel && <AddSymbolDialog watchlist={watchlist} initialSymbol={selectedLevel.symbol} onClose={()=>setDialog(null)} onAdd={entry=>{workspace.update(current=>addWatchEntry(current,entry));openLevelSetup(entry);setToast(`${entry.id} added to your watchlist.`);}}/>}
    {dialog==='layout'&&<LayoutEditor layout={arrangement||dashboard.layout} onClose={()=>setDialog(null)}
      onArrange={rows=>{setDialog(null);arrange(rows);}} onSave={saveDashboard}/>}
    {(dialog==='day-recap'||dialog==='day-risk')&&<React.Suspense fallback={<p role="status">Opening recap…</p>}>
      <DayRecap risk={dialog==='day-risk'} trades={workspace.data.journal?.trades} navigate={navigate} onClose={()=>setDialog(null)}/>
    </React.Suspense>}
    {dialog === 'market-data' && <Modal title="Market data" subtitle="Source and session details" onClose={()=>setDialog(null)}><div className="market-source-details"><p>Current prices prefer fresh trades from your Mac’s IBKR connection and fall back to Yahoo Finance per symbol. Bitstamp supplies its spot crypto pairs and the U.S. Treasury publishes the 2-year yield. Quote labels show the source and the observation time in {zoneLabel}.</p><p>SPY and QQQ Overview 2-minute candles also prefer IBKR. Other chart history and the daily context for indicators come from Yahoo Finance. The chart footer identifies the candle source.</p><p>Yahoo fallback for U.S. stocks and ETFs uses available pre-market and after-hours chart prices during those sessions. Those timestamps are source bar times; changes compare with the last regular close. If no extended-hours observation is available, the last regular-session quote stays labeled with its original date.</p><p>IBKR futures quotes show the verified dated contract. Yahoo selects its own futures contracts and delays ES/NQ by 10 minutes. Yahoo delays VIX and the 10-year yield by 15 minutes. Yahoo stock delivery varies.</p><p>The 2-year rate is the U.S. Treasury’s daily par yield, refreshed hourly. It is a daily reference, not an intraday quote.</p><p>The main charts use regular-session candles. Zone flips use Yahoo regular-session candles. Intraday break-and-retest checks prefer IBKR trades and candles for each verified listing, with a Yahoo Finance fallback. Pre-market prices provide level context; strategy confirmation starts at the regular open. 4-hour candles aggregate actual hourly bars from the U.S. session open; the final bar is shorter. W/M aggregate daily history. Cached readings are labeled; unavailable symbols stay blank. Options bid/ask and Greeks come from IBKR for verified SPY, QQQ and watchlist contracts. Expiration availability varies by listing. Individual options prints require a separate Unusual Whales connection.</p><a className="text-button" href="https://help.yahoo.com/kb/SLN2310.html" target="_blank" rel="noopener noreferrer">Yahoo data sources & delays<ArrowUpRight size={16}/></a><IbkrMarketPreview/></div></Modal>}
    {dialog === 'market-hours' && <Modal title={`Session hours · ${displayTime.timeZone}`} className="market-hours-modal" onClose={()=>setDialog(null)}><MarketHours/></Modal>}
    {dialog==='morning'&&<MorningPrep watchlist={watchlist} news={briefing.news} earnings={briefing.earnings} roles={{QQQ:qqqRoles,SPY:spyRoles}} quotes={quotes} calendar={briefing.calendar} now={briefing.now} onClose={()=>setDialog(null)}/>}
    {dialog === 'tradingview' && <TradingViewDialog symbol={symbol||primarySymbol} marketKey={marketKey} timeframe={timeframe} levelText={levelText} sheet={sheet} onClose={() => setDialog(null)}/>}
    {dialog === 'import' && <ImportDialog kind="levels" initial={levelText} sourceDates={levelSourceDates} draftText={draftLevels} onClose={() => {setDialog(null);setDraftLevels('');}} onImport={(merged,text) => { workspace.update(current=>importLevelList(current,text)); setDialog(null); setDraftLevels(''); setToast(`${merged.updated.length} updated · ${merged.added.length} added · ${merged.carried.length} carried forward for ${formatDate(merged.date)}.`); }}/ >}
    {dialog === 'watch-add' && <AddSymbolDialog watchlist={watchlist} onClose={()=>setDialog(null)} onAdd={addSymbol}/>}
    {dialog === 'watch-import' && <ImportDialog kind="watchlist" initial={watchText} onClose={() => setDialog(null)} onImport={parsed => { workspace.update(current=>replaceWatchlist(current,parsed)); setRemovedEntry(null); setDialog(null); setToast(`Imported ${parsed.length} symbols into your radar.`); }}/ >}
    {workspace.status==='conflict'&&!conflictDismissed&&<WorkspaceConflict workspace={workspace} onClose={()=>setConflictDismissed(true)}/>}
    {dialog === 'plan' && planSnapshot && <PlanDialog symbol={planSnapshot.symbol} marketKey={planSnapshot.marketKey} setup={planSnapshot.setup} context={planSnapshot.context} quote={planSnapshot.quote} onClose={() => setDialog(null)} onSave={plan => { setPlans(p => [{ ...plan, id: crypto.randomUUID(), createdAt:new Date().toISOString(), notes: '', sessionDate:planSnapshot.quote.sessionDate, priceMode:planSnapshot.quote.provider==='IBKR'?'ibkr':'yahoo', marketQuote:{price:planSnapshot.quote.price,observedAt:planSnapshot.quote.observedAt,provider:planSnapshot.quote.provider} }, ...p]); setDialog(null); navigate('journal/plans'); setToast(`${planSnapshot.symbol} draft saved to Trade journal → Plans.`); }}/ >}
    {dialog === 'instrument' && selectedEntry && (chartableEntry(selectedEntry)?<Modal title={`${selectedEntry.symbol} details`} subtitle={selectedEntry.group==='FUND'?'Fund, trading context & catalysts':'Company, trading context & catalysts'} onClose={()=>setDialog(null)} wide className="company-modal"><CompanyDetail onClose={()=>setDialog(null)} key={selectedEntry.id} entry={selectedEntry} sheet={sheet} result={listingQuote(selectedEntry,quotes)} setupInterval={setupInterval} onUseCustom={watchlist.some(entry=>entry.id===selectedEntry.id)?()=>openCustomListing(selectedEntry.id):undefined}/></Modal>:<InstrumentDialog entry={selectedEntry} sheet={sheet} result={listingQuote(selectedEntry,quotes)} onClose={() => setDialog(null)}/>)}
    {toast && <div className="toast" role="status"><Check size={19}/>{toast}<button className="icon-button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={17}/></button></div>}
  </div></LevelAlerts></IbkrStatusProvider></RangeContext.Provider></RiskProvider>;
}

function WatchlistActivity({ count, watchlist, sheet, quotes, now, view, onView, sectorBasis, onSectorBasis, onInspect, onViewAll }) {
  const {quoteStamp}=useDisplayTime();
  const [query,setQuery]=useState(''),[group,setGroup]=useState('All'),[movement,setMovement]=useState('All'),[sort,setSort]=useState('Biggest move');
  const resetFilters=()=>{setQuery('');setGroup('All');setMovement('All');setSort('Biggest move');};
  const matches=filterWatchlist(watchlist,quotes,{query,group,movement,sort});
  const rows=matches.slice(0,count);
  const pending=watchlist.filter(e=>!listingQuote(e,quotes)||listingQuote(e,quotes).status==='loading').length;
  const filtered=!!query||group!=='All'||movement!=='All'||sort!=='Biggest move';
  return <section className="panel watchlist-panel compact"><div className="section-heading watchlist-activity-heading"><div className="inline-heading"><h2>Watchlist activity</h2><span className="muted">{watchlist.length} symbols</span></div>
    <div className="watchlist-activity-actions"><div className="segmented" role="group" aria-label="Watchlist view">
      <button type="button" aria-pressed={view==='movers'} onClick={()=>onView('movers')}>Movers</button>
      <button type="button" aria-pressed={view==='sectors'} onClick={()=>onView('sectors')}>Sectors</button>
    </div><button className="text-button" onClick={onViewAll}>View all<CaretRight size={15}/></button></div></div>
    {view==='sectors'?<WatchlistSectors watchlist={watchlist} quotes={quotes} now={now} basis={sectorBasis} onBasis={onSectorBasis} onInspect={onInspect}/>:<>
    <div className="filters watchlist-filters"><label className="search-input"><MagnifyingGlass size={17}/><input aria-label="Search watchlist" placeholder="Find a symbol or exchange" value={query} onChange={e=>setQuery(e.target.value)}/></label><select aria-label="Filter movement" value={movement} onChange={e=>setMovement(e.target.value)}><option value="All">All moves</option><option>Gainers</option><option>Losers</option><option>Unchanged</option></select><select aria-label="Filter asset group" value={group} onChange={e=>setGroup(e.target.value)}><option value="All">All assets</option>{Object.entries(WATCH_GROUPS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><select aria-label="Sort watchlist" value={sort} onChange={e=>setSort(e.target.value)}><option value="Biggest move">Biggest move (%)</option><option value="Top gainers">Top gainers (%)</option><option value="Top losers">Top losers (%)</option><option value="Symbol">Symbol A–Z</option><option value="Default">Watchlist order</option></select>{filtered&&<button className="text-button watchlist-reset" onClick={resetFilters}>Reset</button>}</div>
    <p className="watchlist-ranking-note">{sort==='Biggest move'?'Largest percentage moves, up or down. ':''}{['Symbol','Default'].includes(sort)?'Mover filters use available percentage changes.':'Stale or missing changes rank last.'}{pending>0&&<span role="status"> Loading {pending} quotes…</span>}</p>
    <div className="table-scroll"><table className="watch-table"><thead><tr><th className="spark-cell" aria-label="Latest session trend"/><th>Symbol</th><th>Last price</th><th>Change</th><th>At level</th><th>Status</th><th className="reason-col">What to watch</th><th className="row-arrow"/></tr></thead><tbody>{rows.map(entry=>{
      const result=listingQuote(entry,quotes),q=result?.quote,state=entryState(entry,sheet,result),zone=state.location?.zone;
      return <tr key={entry.id} data-watchlist-id={entry.id} onClick={()=>onInspect(entry)}><td className="spark-cell">{q?.trend?.length>1?<Sparkline tone={quoteTone(q)} data={q.trend}/>:<Minus size={20} className="muted"/>}</td><td><button className="symbol-button" onClick={e=>{e.stopPropagation();onInspect(entry);}}>{entry.symbol}</button></td><td className="numeric" data-label="Last price">{quotePrice(q)}<small className="quote-cell-stamp">{q?`${isExtendedQuote(q)?q.session+' · ':''}${quoteStamp(q)}`:result?.status==='loading'?'Loading…':'Unavailable'}</small>{q&&<small className="quote-cell-stamp" title={result.liveFallback}>{quoteSourceLabel(result)}</small>}</td><td data-label="Change" className={`numeric ${quoteTone(q)}`}>{quoteChange(q)}</td><td className="zone-cell" data-label="At level">{zone?`${zoneName(zone.type)} ${zoneText(zone)}`:state.location?.label||'—'}</td><td data-label="Status"><Status text={state.label} tone={state.tone}/></td><td className="reason-col">{state.reason}</td><td className="row-arrow"><CaretRight size={15}/></td></tr>;
    })}</tbody></table></div>
    {rows.length===0&&(watchlist.length===0?<Empty icon={Tag} title="Your watchlist is empty">Add a symbol to start following it.<button className="button primary" onClick={onViewAll}><Plus size={17}/>Manage watchlist</button></Empty>:pending>0?<p className="watchlist-loading" role="status">Loading watchlist quotes…</p>:<Empty title="No symbols match">Try another symbol or reset your filters.<button className="button outline" onClick={resetFilters}>Reset filters</button></Empty>)}
    <div className="table-footer"><span>{rows.length} of {matches.length} matching symbols</span><span>Source and trade time shown per quote</span></div></>}
  </section>;
}

function LevelLinkDialog({instrument,destination,historical,onChoose,onAdd,onClose}){
  return <Modal title={`${instrument.symbol} levels`} subtitle={`Levels updated ${formatDate(instrument.sourceDate)} · ${instrument.timeframe}${instrument.carriedForward?' · Carried forward':''}`} onClose={onClose}>
    {destination.kind==='choose'?<><p className="form-help">This symbol has more than one U.S. listing in your watchlist. Choose the exchange for this setup.</p><div className="level-listing-choices">{destination.entries.map(entry=><button className="button outline" key={entry.id} onClick={()=>onChoose(entry)}>{entry.id}<CaretRight size={16}/></button>)}</div></>:<><p className="form-help">{historical?'Saved historical levels are shown below. No setup checks run against archived lists.':instrument.futures?'This futures instrument has no confirmed market-data mapping in the app. Its supplied levels remain available below; no stock or spot-crypto prices are substituted.':'The level sheet does not specify an exchange, and this symbol has no verified U.S. listing saved here. Add its exact listing to enable the chart and setup checks when Yahoo provides data.'}</p>{!instrument.futures&&!historical&&<button className="button primary" onClick={onAdd}><Plus size={17}/>Add listing & open setup</button>}</>}
    <h3 className="detail-heading">Your supplied levels</h3>{instrument.zones.map((zone,i)=><div className="level-row" key={i}><span className={zone.type==='S'?'red':zone.type==='D'?'green':'amber'}>{zoneName(zone.type)}</span><strong>{zoneText(zone)}</strong></div>)}
  </Modal>;
}

function AddSymbolDialog({watchlist,initialSymbol='',onClose,onAdd}) {
  const [symbol,setSymbol]=useState(initialSymbol),[exchange,setExchange]=useState(initialSymbol?'':'NASDAQ'),[group,setGroup]=useState('STOCKS'),[error,setError]=useState('');
  const changeGroup=value=>{setGroup(value);setError('');if(!WATCH_EXCHANGES[value].includes(exchange))setExchange(initialSymbol?'':WATCH_EXCHANGES[value][0]);};
  const submit=e=>{
    e.preventDefault();
    try {
      const entry=newWatchEntry({symbol,exchange,group});
      if(watchlist.some(item=>item.id===entry.id))throw new Error(`${entry.id} is already in your watchlist.`);
      onAdd(entry);
    }catch(err){setError(err.message);}
  };
  return <Modal title="Add symbol" subtitle="Follow another instrument in your saved watchlist." onClose={onClose} className="watchlist-add-modal" initialFocus="#watch-symbol"><form onSubmit={submit}>
    <label className="block-label" htmlFor="watch-symbol">Ticker symbol<input id="watch-symbol" readOnly={!!initialSymbol} autoComplete="off" spellCheck={false} required maxLength={24} placeholder={group==='FUTURES'?'NQ1!':group==='CRYPTO'?'BTCUSD':'e.g. NVDA'} value={symbol} onChange={e=>{setSymbol(e.target.value.toUpperCase());setError('');}} aria-describedby="watch-symbol-help" aria-invalid={!!error}/></label>
    <div className="form-grid"><label>Asset type<select value={group} onChange={e=>changeGroup(e.target.value)}>{Object.entries(WATCH_GROUPS).filter(([value])=>!initialSymbol||['STOCKS','DEPOSITARY RECEIPT','FUND'].includes(value)).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>Exchange<select value={exchange} onChange={e=>{setExchange(e.target.value);setError('');}}>{initialSymbol&&<option value="">Choose exchange</option>}{WATCH_EXCHANGES[group].map(value=><option key={value}>{value}</option>)}</select></label></div>
    <p className="form-help" id="watch-symbol-help">Use the listing’s exchange and asset type. Quotes load automatically when supported by the current feed. Your existing level sheet stays separate.</p>
    {symbol.trim()&&<div className="watchlist-symbol-preview"><Tag size={18}/><strong>{exchange}:{symbol.trim()}</strong><span>{WATCH_GROUPS[group]}</span></div>}
    {error&&<div className="form-error" role="alert"><WarningCircle size={18}/>{error}</div>}
    <div className="modal-footer"><button type="button" className="text-button" onClick={onClose}>Cancel</button><button className="button primary" type="submit"><Plus size={18}/>{initialSymbol?'Add & open setup':'Add to watchlist'}</button></div>
  </form></Modal>;
}

function InstrumentDialog({entry,sheet,result,onClose}) {
  const {quoteStamp}=useDisplayTime();
  const q=result?.quote,instrument=matchingInstrument(entry,sheet),state=entryState(entry,sheet,result);
  return <Modal title={entry.symbol} subtitle={`${entry.exchange} · ${groupLabels[entry.group]} · ${q?quoteSourceLabel(result):'Market data'}`} onClose={onClose}><div className="instrument-detail-price"><strong>{quotePrice(q)}</strong><Status text={state.label} tone={state.tone}/></div><p className="detail-reason">{state.reason}</p>{q&&<><div className="detail-metric"><span>Day change</span><strong className={quoteTone(q)}>{quoteChange(q)}</strong></div><p className="form-help">{q.name} · {quoteStamp(q)}<br/>{quoteDelay(q)}{result.status==='stale'?` · ${result.message}`:''}</p><div className="detail-metric"><span>Session volume</span><strong>{q.volume==null?'—':q.volume.toLocaleString('en-US')}</strong></div></>}<h3 className="detail-heading">Your listed levels <small>· {instrument?.sourceDate||sheet.date}{instrument?` · ${instrument.timeframe}${instrument.carriedForward?' · Carried forward':''}`:''}</small></h3>{instrument?instrument.zones.map((z,i)=><div className="level-row" key={i}><span className={z.type==='S'?'red':z.type==='D'?'green':'muted'}>{zoneName(z.type)}</span><strong>{zoneText(z)}</strong></div>):<p className="muted">No matching levels in your sheet. {entry.group==='CRYPTO'&&!q&&' Waiting for a spot quote from your exchange.'}</p>}<div className="level-info"><Info size={18}/><p>{entry.group==='FUTURES'?'The displayed futures contract may differ from your continuous chart.':'The zone status describes price location. It does not confirm a price reaction or options liquidity.'}</p></div></Modal>;
}

function TradingViewDialog({symbol,marketKey,timeframe,levelText,sheet,onClose}) {
  const carried=Object.values(sheet.instruments).filter(item=>item.carriedForward);
  const [copied,setCopied]=useState(false), [error,setError]=useState('');
  const intervals={'2m':'2','5m':'5','15m':'15','30m':'30','1h':'60','4h':'240',D:'D',W:'W',M:'M'};
  const chartUrl=`https://www.tradingview.com/chart/?${new URLSearchParams({symbol:marketKey?.includes(':')?marketKey:`${symbol==='QQQ'?'NASDAQ':'AMEX'}:${symbol}`,interval:intervals[timeframe]})}`;
  async function copy() {try {await navigator.clipboard.writeText(levelText);setCopied(true);setError('');}catch {setError('Select the sheet below and copy it manually.');}}
  return <Modal title="gunner’s lvls" subtitle="Your levels, ready for TradingView." onClose={onClose} wide><div className="tv-toolkit"><p>The indicator uses a daily level list to draw supply, demand and gap zones. Copy your current sheet, then paste it into the indicator’s settings on TradingView.</p><div className="tv-actions"><a className="button primary" href={TV_SCRIPT} target="_blank" rel="noopener noreferrer">Open gunner’s lvls<ArrowUpRight size={18}/></a><a className="button outline" href={chartUrl} target="_blank" rel="noopener noreferrer">Open {symbol} chart · {timeframe}<ArrowUpRight size={18}/></a></div><ol><li>Open the script and add it to your favorites in TradingView.</li><li>Open your chart, then add gunner’s lvls from Indicators.</li><li>Paste this sheet into the indicator’s settings.</li></ol>{carried.length>0&&<p className="small-copy amber">This combined sheet includes carried-forward levels: {carried.map(item=>`${item.symbol} (${item.sourceDate})`).join(', ')}. The copied format has one header date; individual source dates remain saved in this app.</p>}<label>Current level sheet<textarea readOnly rows={7} value={levelText} onFocus={e=>e.target.select()}/></label><button className="button outline" onClick={copy}>{copied?<Check size={18}/>:<Copy size={18}/>} {copied?'Copied level sheet':'Copy level sheet'}</button>{error && <p role="status" className="amber">{error}</p>}<p className="small-copy muted">This protected Pine indicator runs on TradingView. The app independently flips zones using confirmed Yahoo candles on each level’s source timeframe. The protected Pine script is not running here, and changes do not sync automatically.</p></div></Modal>;
}
