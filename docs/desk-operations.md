# Trading Desk operations

## Runtime and data boundaries

The standalone Node server serves the built React application, authenticated JSON APIs and browser installation assets. The static worker does not implement the private APIs. Local previews and test servers use loopback. Production uses a separate service identity and HTTPS origin. Keep databases, encryption keys, connection profiles, caches, environment files, screenshots and receipts outside source control.

An owner session gates private routes. Writes require an origin check and CSRF token. Bank records and expense attachments also require the short-lived ledger grant. Account settings display opaque references to other sessions, never cookies or stored identifiers. Device labels come from the user agent and may be unknown after restart. Revocation invalidates subsequent requests. The external AI block applies before new model calls, including transcription. It cannot recall an earlier request.

Workspace writes use optimistic revision checks. Journal reviews, practice, research lists, goals, news bookmarks and expense records have separate revisioned indexes. Attachments are stored outside the public build. Device preferences and some alert rules are local to one browser. The notification worker never caches API responses. Closing a tab ends its local monitoring.

## Feeds and calculations

- Read provider, observation time, listing, session, delay and coverage together. Closed market and unavailable feeds have different meanings. Ticker changes must never display another listing’s readings. The scheduled clock does not detect unexpected halts.
- Observe setup confirmations on closed candles. A break crosses the full zone. A later candle must revisit it and close on the breakout side. The sheet date and source interval are separate from the chart interval. Drawings do not change confirmation rules.
- Options Chain shows a window of verified contracts. Quote width is ask minus bid. Percentage width uses the midpoint. The archive records viewed live windows, up to 2,500 samples, with an optional shorter retention period. Pausing stops new captures. Open interest is a dated observation. Volume above it does not establish intent.
- Contract scenarios depend on model inputs and quote freshness. Distinguish a hypothetical mark, a plan, recorded fills and a broker position. Never use the UI to send orders during QA. Activity comparisons and published news timestamps cannot prove causation.
- Markets comparisons match return intervals. Historical volatility uses complete daily log returns. Sector ETF performance and watchlist breadth reflect the selected samples.
- Journal net results require known fees. The expense adjustment includes only explicitly selected additional USD costs. The transfer ledger measures cash movements independently. Preserve original amounts and use available dated conversion rates. A missing conversion is unavailable. Review duplicates and installment groupings before summing exports.
- [Chart data](chart-grid-feed.md), [portfolio calculations](portfolio-manager.md) and [performance checks](performance.md) give additional implementation details.

## Release and recovery

1. Check the expected live revision, published main branch and candidate tree. Inspect changes for private data. Use isolated fixture directories for tests. Run the build before the Node suite and Sites checks. Run the affected browser suites and the daily workflow. Keep captures out of Git.
2. Use the managed release service with the expected predecessor and tested commit. It checks upstream history and protected file hashes, builds offline and verifies a stopped-service backup before activation. Dependency changes require a separate administrator review. Keep every managed backup and previous build.
3. Compare public and origin asset hashes. Verify HTTPS redirects, signed-out login, private route rejection, blocked source paths, service errors and backup receipt. Never force active tabs to reload. A failed check requires reconciling the current service, upstream and receipt before retrying.
4. The workspace copy check opens a temporary SQLite copy, checks integrity and reads the workspace document. It does not exercise a managed backup. The daily workflow restarts a temporary application from copied fixture state. For a full recovery drill use a protected, isolated copy of a verified backup and its matching code and keys. Disable outbound broker, bank, notification and AI access. Verify every database, attachment index, journal, account boundary and workspace revision before considering a production restore. Never replace live state with a rehearsal copy.

## Daily regression

After building, run `node scripts/daily-workflow-qa.mjs`. It uses Chromium by default. Set `DESK_ENGINE` to `firefox` or `webkit` for those Playwright engines. Optional executable paths use `DESK_FIREFOX` or `DESK_WEBKIT`. The test uses synthetic records, follows a contract to Ask DESK, saves a skipped setup and verifies the journal and chat after restarting with the isolated copy. Test real Safari and device installation separately.

## Owner verification after an update

Under Settings → Workspace, use Signed-in workflow checks to record what you observed. Run the return test with the current build on the target device. Check ticker, contract, timeframe and scroll position after switching apps. Leave anything you could not observe unchecked. Inspect the exported report locally before sharing it. Browser engine tests with fixtures and unauthenticated release checks cannot verify the owner's device, login, data subscriptions or screen reader.

## Private records and recovery

The workspace download is unencrypted. Account history is optional. Bank rows, review rules, expenses and matching receipts require a separate opt-in and the existing Transfers grant. Recheck the unlock if the download is interrupted. No session token belongs in an export. Hold a private copy before choosing an expiry policy. Explicitly dated archives can expire only after opting in. Pinned, restored, automatically archived and undated chats are excluded. Execution recordings can be capped at a shorter lifetime separately. These choices do not remove managed backups.

Release receipts record successful activation checks. The optional administrator inventory is read locally to compare dated receipts, required files, prior builds and copy rehearsals. A receipt only covers its recorded date. An isolated copy check cannot verify a full restore or prove sign-in. Before accepting a release baseline, rehearse with the matching prior build and a separate private copy in an isolated environment, disable outbound feeds, verify the owner can access the expected records, then reopen and recheck. Keep all retained originals and previous applications untouched.
