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
export function DeskGuide(){
  return <section className="workspace-panel desk-guide">
    <h2>Desk guide</h2>
    <p>Search with ⌘ K or Ctrl K. Customize shortcuts under Workspace. In a focused chart, use + and − to zoom, arrows to pan, A for automatic price scaling and Home to reset the view. On touchscreens, choose Interact with chart, then Done to scroll.</p>
    <details><summary>Daily workflow</summary>
      {steps.map(([name,route,body])=><p key={name}><a href={'#'+route} className="text-button">{name}</a> · {body}</p>)}
    </details>
    <details><summary>Release history</summary>
      <h3>December 2026</h3>
      <ul>
        <li>Mobile navigation, bid and ask on small screens, standalone installation and touch controls.</li>
        <li>Account sessions, external AI controls, private exports, history preferences and workspace copy checks.</li>
        <li>Expense records, notification delivery, headline groups and dedicated Markets and Watchlist pages.</li>
        <li>Journal reviews, practice, account comparisons, active trades, contract comparisons and Ask DESK follow-ups.</li>
        <li>Overview layouts, linked charts, level history, custom navigation and connection recovery.</li>
      </ul>
    </details>
  </section>;
}
