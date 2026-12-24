// Only these labels and outcomes can appear in a downloaded report.
export const checks=[
  ['session','Confirm the current desk','Check the address and the signed-in account privately. Confirm the correct desk is open and the sidebar shows all expected destinations.'],
  ['signin','Confirm normal sign-in','In your own private browser window, confirm you reached the right desk through your usual sign-in and verification prompt. If you resumed an existing session, skip this check. Never include codes or credentials in a report.'],
  ['levels','Reopen Key Levels','From the sidebar, open Key Levels. Confirm the instrument, level date and timeframe. Once any pending saves finish, refresh once and confirm the same page and levels return. Do not import or edit levels.'],
  ['overview','Check session data','Open Overview. Check the session clock, a source timestamp, the next event and the date of your saved levels. Delayed or missing readings should be clearly labeled.'],
  ['chain','Inspect a contract','In Options Chain, pick a ticker, expiration and strike. Open contract details and compare bid, ask, spread and observation time with the visible row. Leave the selection in place.'],
  ['return','Switch tabs and apps','Start the return counter here. In Options Chain, note your selection and scroll position. Switch to another tab, then back. Switch to IBKR or TradingView and back twice. Verify the view stays in place without a reload and timestamps recover. Return here to stop the counter.'],
  ['safari','Check Safari on a Mac','In native Safari on your Mac, repeat the app-switch test after a longer break. Check for reloads, frozen quotes or lost selections. Compare memory before and after in Activity Monitor if available. Skip on other devices.'],
  ['positions','Compare a read-only position','Compare an already visible TWS snapshot with the same broker account and exact contract, including expiry, side, strike and quantity. Check the snapshot time. Skip if no authorized reading is visible.'],
  ['reconnect','Verify recovery after an interruption','Only after a naturally occurring connection interruption, check that stale values were identified and fresh times resumed on the same contract. Leave connections alone. Skip if no interruption was observed.'],
  ['ask','Inspect an existing conversation','In Ask DESK, open a saved conversation and check the ticker, time and source labels. Keep questions, screenshots and audio private. Do not send a message.'],
  ['journal','Review a recorded execution','Open Journal center. Compare an existing execution with its source account, fees and available evidence. A missing snapshot should be identified. Skip if no existing record is available.'],
  ['portfolio','Inspect portfolio boundaries','Open Portfolio Manager and review an existing account. Check the account label, reporting currency and snapshot date. Stay away from order and sync controls.'],
  ['transfers','Review Transfers privately','Open Transfers and inspect the account boundary and date of an existing record. If access is locked or no record is available, skip this step. Do not sync, import, edit or send anything.'],
  ['controls','Check conditional controls','Open a read-only details dialog and a page with a missing or delayed source. Check that controls are reachable, disabled actions have explanations and links lead to usable destinations. Skip any unavailable scenario.'],
  ['navigation','Check research navigation','Use the sidebar to switch among Markets, Watchlist, News and Ask DESK. Confirm News remains reachable and each view opens the expected destination.'],
  ['keyboard','Navigate without a mouse','Use Tab and Shift+Tab to move through controls. Verify focus is visible. Open search with the keyboard, close it with Escape and confirm focus returns to the prior control.'],
  ['reader','Check screen reader output','With VoiceOver or your usual screen reader, check headings and navigation. Read a contract row, including call or put, strike, bid and ask. Skip if no screen reader is available.'],
  ['scale','Check text scaling and touch','Set browser zoom to 200% and check navigation, dialogs and tables. Restore the original zoom. On a touch device, test scrolling, orientation and reachable close buttons.'],
  ['long','Return near the end of the session','After a normal trading session, revisit the same ticker, confirm the current data status and verify the journal and menu still respond. Skip if the session was too short.']
];

export const states=['Pending','Pass','Fail','Skipped'];
const browsers=['Safari','Chrome','Firefox','Edge','Chromium','Headless Chromium','Opera','Other'];
const devices=['Mac','iPhone or iPad','Windows','Linux','Android','Other'];
const numberVersion=/^\d{1,4}(?:\.\d{1,5}){0,3}$/;
const safeBuild=/^[\w-]{6,32}$/;
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=9999?v:0;
const known=(set,item)=>set.includes(item)?item:'Other';

export function checkContext(agent,build,touch=0){
  const families=[
    ['Edge',/\b(?:Edg|EdgA|EdgiOS|Edge)\/([\d.]+)/],
    ['Opera',/\bOPR\/([\d.]+)/],
    ['Firefox',/\b(?:Firefox|FxiOS)\/([\d.]+)/],
    ['Headless Chromium',/\bHeadlessChrome\/([\d.]+)/],
    ['Chromium',/\bChromium\/([\d.]+)/],
    ['Chrome',/\b(?:Chrome|CriOS)\/([\d.]+)/],
    ['Safari',/\bVersion\/([\d.]+).*Safari\//],
  ];
  const family=families.find(([,pattern])=>pattern.test(agent));
  const version=family?.[1].exec(agent)?.[1];
  return {
    browser:family?.[0]||'Other',version:numberVersion.test(version)?version:null,
    platform:/iPhone|iPad|iPod/.test(agent)||/Macintosh/.test(agent)&&touch>1?'iPhone or iPad':
      /Android/.test(agent)?'Android':/Macintosh/.test(agent)?'Mac':/Windows/.test(agent)?'Windows':/Linux/.test(agent)?'Linux':'Other',
    build:/^\/assets\/index-([\w-]{6,32})\.js$/.exec(build)?.[1]||null
  };
}

export function cleanRun(value){
  if(!value||value.format!==1||!Number.isSafeInteger(value.started)||value.started<=0||value.started>8640000000000000)return null;
  const browser=known(browsers,value.browser),platform=known(devices,value.platform);
  const outcomes={};
  for(const [id] of checks){
    const item=value.outcomes?.[id];
    outcomes[id]=states.includes(item)?item:'Pending';
    if(id==='safari'&&(browser!=='Safari'||platform!=='Mac'||value.device!=='Physical device')&&item==='Pass')outcomes[id]='Pending';
  }
  return {
    format:1,browser,platform,started:value.started,
    version:typeof value.version==='string'&&numberVersion.test(value.version)?value.version:null,
    build:typeof value.build==='string'&&safeBuild.test(value.build)?value.build:null,
    site:value.site==='Production'?'Production':'Other or unconfirmed',
    device:['Physical device','Emulated device'].includes(value.device)?value.device:'Unconfirmed',
    outcomes,step:checks.some(([id])=>id===value.step)?value.step:checks[0][0],
    armed:value.armed===true,returns:count(value.returns),interruptions:count(value.interruptions)
  };
}

export function summarizeChecks(run){
  return Object.fromEntries(states.map(state=>[state,checks.filter(([key])=>run.outcomes[key]===state).length]));
}

// Reconstruct every field at export time. No free text, user agent, URL,
// storage contents, connection details or financial records are copied.
export function checkReport(value,now=Date.now()){
  const run=cleanRun(value);
  if(!run)throw Error('Start the checklist first.');
  return {
    format:1,assessment:'Owner observations only. No release decision.',
    startedAt:new Date(run.started).toISOString(),exportedAt:new Date(now).toISOString(),
    ownerReportedSite:run.site,ownerReportedDevice:run.device,
    reportedBrowser:run.browser,reportedVersion:run.version,reportedPlatform:run.platform,
    deskBuild:run.build,observedChainReturns:run.returns,interruptedCounters:run.interruptions,
    counts:summarizeChecks(run),
    checks:checks.map(([id,label])=>({id,label,result:run.outcomes[id]}))
  };
}

// Observe the Options Chain only. A single tab switch can trigger both focus
// and visibility changes. Record one return after visibility and focus agree.
export function observeReturns(win,doc,record,expire){
  const duration=15*60000,deadline=Date.now()+duration;
  let away=false;
  const chain=()=>/^#options(?:\/|$)/.test(win.location.hash);
  function leave(){away=chain();}
  function enter(){
    // A frozen page may resume before its previously scheduled timeout.
    if(Date.now()>=deadline){stop();expire();return;}
    if(!away||doc.hidden||!doc.hasFocus())return;
    away=false;
    if(chain())record();
  }
  function visibility(){if(doc.hidden)leave();else enter();}
  function navigate(){away=false;}
  function hide(event){if(event.persisted)leave();}
  function show(event){if(event.persisted)enter();}
  win.addEventListener('pagehide',hide);
  win.addEventListener('pageshow',show);
  win.addEventListener('blur',leave);
  win.addEventListener('focus',enter);
  win.addEventListener('hashchange',navigate);
  doc.addEventListener('visibilitychange',visibility);
  const timer=win.setTimeout(()=>{stop();expire();},duration);
  function stop(){
    win.clearTimeout(timer);
    win.removeEventListener('pagehide',hide);
    win.removeEventListener('pageshow',show);
    win.removeEventListener('blur',leave);
    win.removeEventListener('focus',enter);
    win.removeEventListener('hashchange',navigate);
    doc.removeEventListener('visibilitychange',visibility);
  }
  return stop;
}
