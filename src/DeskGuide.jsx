import {useState} from 'react';

const steps=[
  ['Prepare the session','overview','Check the market clock, source timestamps, next release and dated levels. Choose a dashboard preset or edit the panel order. Breadth covers the available watchlist.'],
  ['Review a setup','levels','Check the sheet date and source timeframe before comparing zones. A confirmed break requires a closed candle beyond the zone. A retest needs a later candle. Open the chart tools to compare intervals, draw or reset the view.'],
  ['Compare contracts','options','Select a listing, expiration and strike. Compare the bid, ask, size, volume and timestamp before opening contract details. Saved snapshots only cover observations collected by the desk.'],
  ['Follow a trade','options','Track a selected contract, then open Active trades to review pinned quotes, plans and available fills. A plan does not send an order. Check current positions with your broker.'],
  ['Ask a question','ask','Use Ask about this contract or start with a headline. Review the draft and any attachments before sending. Check the cited source and observation time. OpenAI sharing can be blocked in Account settings.'],
  ['Review the day','journal/reports','Choose Journal center and a month. Check incomplete fees and duplicate flags, record skipped setups, and keep practice results separate. Compare notes with the original broker records.'],
  ['Follow the market','markets/overview','Open the calendar for release details. Set reminders while the desk is open. Search News by publisher or headline and bookmark individual sources.'],
  ['Organize research','watchlist','Create a named list from existing listings. Use Settings to manage the underlying symbol list. Check the exchange when two symbols look alike.'],
  ['Review accounts','portfolio','Check ownership, currency and snapshot dates before combining values. Scenarios are illustrative. Trading controls have a separate order review and confirmation.'],
  ['Check expenses','settings/transfers','Unlock the ledger to review matching and conversion details. Only deduct extra costs once. Keep forecasts separate from completed payments.'],
  ['Manage alerts','ask/alerts','Open Notification center for monitoring and delivery settings. Browser rules depend on the active chain. Missing or delayed feeds can pause checks.'],
  ['Recover a connection','settings/connections','Check feed status before refreshing. Leave the desk open during interruptions. Saved data may remain visible while live values are unavailable.']
];
const topics=[
  ['Market coverage','overview','The watchlist describes the symbols you selected. Exchange data requires a dated, authorized source. Check the exchange, delay, observation time and count of covered symbols before comparing breadth. Missing TICK, ADD and TRIN readings stay unavailable.'],
  ['Chart tools and linked views','overview','Use the header icons to show indicators, drawings and levels. Drag the right price axis to scale. Fit levels brings distant zones into view. Reset view keeps drawings. Use a linked chart grid to compare the same timestamp and inspect coverage gaps.'],
  ['Daily level sheets','levels','Check the date and source timeframe before saving. Compare overlapping zones from the same session. Supply changes role on a completed close above the entire zone. Demand changes role on a close below it. A wick alone leaves the role unchanged.'],
  ['Strategy rules and versions','overview','Review the confirmation and retest settings before activating changes. Review a past setup against the saved rule version from its entry. An older trade without a recorded version can only use a fallback.'],
  ['Supply and demand alerts','options','Turn on Level alerts on Overview or Options Chain. Open the bell and expand Nearby levels to see live matches. Hide today silences that ticker’s level alerts in this browser for the U.S. session. Restore hidden tickers brings them back. Setup invalidations remain in Notification center.'],
  ['Option quotes and sensitivities','options','Enter a symbol, expiry, strike and side to locate a contract. Move between strikes with the arrow keys. The spread percentage uses the midpoint. Compare quote ages and check which expirations have observations before reading volatility charts.'],
  ['Flow and activity','options','IBKR volume above open interest describes totals. Individual Unusual Whales prints have their own timestamps and coverage. Compare calls and puts separately. Neither source establishes intent.'],
  ['Plans, fills and risk','options','Record your planned quantity, stop and risk separately from executions. Link the correct journal fill and check partial exits. A missing mark or fee limits totals. Use the optional position check only with a connected broker and verified pinned contracts.'],
  ['Screen sharing','options','Open More and choose Private trading mode before sharing. Review the visible tickers. Share only that tab. Other tabs, downloaded files and operating system notifications remain outside the desk.'],
  ['Ask DESK evidence','ask','Choose a ticker and timeframe, or start from a contract. Select a source to inspect its record. When a follow-up is ambiguous, include the symbol and expiration. Review delayed readings and calculation warnings before reusing a conclusion.'],
  ['Audio and image sharing','ask','Use keyboard dictation or choose a short audio clip. Confirm the clip and check the returned draft before sending. Approve images individually and crop out private details. The account sharing control blocks external AI requests.'],
  ['Session summaries and playbook','ask','Review morning, midday and closing summaries when available. Compare readings from the same provider. Use the structured checks in your lesson to compare recorded conditions. An absent rule or unavailable candle cannot verify a setup.'],
  ['Trade review and evidence','journal/reports','In Journal center, choose the account and month. Check unmatched records, missing fees and overlapping imports. Open a trade to review snapshots, tags and attachments. Keep each account currency separate. Use the statement export controls to choose the fields you need.'],
  ['Strategy tests and premium replay','journal/reports','Open Historical strategy test and choose a date range with saved sheets. Enter spread, slippage and fees. Reserve sessions before testing. Once you review a reserved date, later tests on it are no longer independent. Recorded premium bars can have gaps.'],
  ['Market research and events','markets/overview','Pin markets and review participation over time. Check release schedules and the reporting timezone. Open the calendar or earnings view for estimates and reminders. A comparison around an event only measures observed price changes.'],
  ['News and watchlists','markets/news','Search by publisher or symbol. Open a story group to compare the original sources. Save relevant stories or take a headline to Ask DESK. Choose which holdings to include when personalizing news.'],
  ['Account comparisons','portfolio','Choose matching ownership, date range and currency before comparing balances. Review deposits and withdrawals separately from returns. Scenario values depend on supplied holdings, prices and rates. Check the observation date of any ETF breakdown.'],
  ['Statements and upcoming payments','settings/transfers','Unlock Transfers & Costs. Set the review dates and match the statement to the same account or card. Look for entries found only on one side. Add recurring forecasts with a negative amount for payments. Mark expenses already included in your results.'],
  ['Notifications and devices','ask/alerts','Review active, paused and expired rules. Set quiet hours and select delivery options. Browser notifications require permission. Keep a desk window open for browser rules. For background setup alerts, open Notification center, expand Manage monitoring and delivery and check enrollment. Send a test notification and check Delivery history. A provider can accept a message even if your device hides the banner.'],
  ['Backups and offline access','settings/workspace','Check the latest backup receipt and run the isolated copy check. Save an offline review with a unique passphrase and open the downloaded HTML file before disconnecting. It contains a dated selection. Keep the separate transfer and portfolio exports with your records.'],
  ['Account and recovery','settings/account','Review signed-in devices and revoke sessions you no longer use. Keep recovery codes somewhere private. Review external AI sharing before adding account context. Workspace preferences can be transferred separately from sign-in details.']
];

export function DeskGuide(){
  const [query,search]=useState('');
  const words=query.toLowerCase().trim().split(/\s+/);
  const found=topics.filter(([title,,body])=>words.every(word=>(title+' '+body).toLowerCase().includes(word)));
  return <section className="workspace-panel desk-guide">
    <h2>Desk guide</h2>
    <p>Search with ⌘ K or Ctrl K. Customize shortcuts under Workspace. In a focused chart, use + and − to zoom, arrows to pan, A for automatic price scaling and Home to reset the view. On touchscreens, choose Interact with chart, then Done to scroll.</p>
    <details><summary>Daily workflow</summary>
      {steps.map(([name,route,body])=><p key={name}><a href={'#'+route} className="text-button">{name}</a> · {body}</p>)}
    </details>
    <label>Find a topic <input type="search" value={query} onChange={e=>search(e.target.value)} placeholder="Search the guide"/></label>
    <p role="status">{found.length?found.length+' topics':'No matching topics. Try a shorter search.'}</p>
    {found.map(([title,route,body])=><details key={title}>
      <summary>{title}</summary>
      <p>{body}</p>
      <a className="text-button" href={'#'+route}>{steps.find(([,path])=>path===route)?.[0]||'Go to '+route.replace('/',' · ')}</a>
    </details>)}
    <details><summary>Release history</summary>
      <h3>December 2026</h3>
      <ul>
        <li>Review signed-in workflows in Settings → Workspace. Keep the page open while you switch tabs to test contract selection and scroll position.</li>
        <li>Customize chart, drawing and Options Chain shortcuts. Use the alert center to manage rules and review their monitoring status.</li>
        <li>Review Ask DESK figures against their source rows, compare statements by account and trace completed trades to the saved rules.</li>
        <li>Compare FX and expense records with matching dates. Include portfolio or unlocked bank records in a workspace download only when needed.</li>
        <li>View recorded exchange participation or connect permitted IBKR market statistics. Missing coverage stays visible.</li>
        <li>Expanded alerts, mobile trade monitoring, keyboard controls, accessible quote descriptions and a searchable guide.</li>
        <li>Market comparisons, journal evidence, fee rounding, statement matching and installment forecasts.</li>
        <li>Ask DESK summaries, evidence links, voice drafts and image comparisons.</li>
        <li>Expiration comparisons, private trading mode, risk review and optional broker position checks.</li>
        <li>Versioned rules, faster chart switching, offline review, provider status and recovery checks.</li>
        <li>Mobile navigation, bid and ask on small screens, standalone installation and touch controls.</li>
        <li>Account sessions, external AI controls, private exports, history preferences and workspace copy checks.</li>
        <li>Expense records, notification delivery, headline groups and dedicated Markets and Watchlist pages.</li>
        <li>Journal reviews, practice, account comparisons, active trades, contract comparisons and Ask DESK follow-ups.</li>
        <li>Overview layouts, linked charts, level history, custom navigation and connection recovery.</li>
      </ul>
    </details>
  </section>;
}
