# Trading Desk performance checks

Run `npm run build` and `node scripts/desk-audit-qa.mjs`. The script signs in to a disposable local workspace. The market, briefing and chain use fixtures. Compare several runs on the same host and browser with similar load. This measures a repeatable user path, including browser automation, and cannot estimate production broker latency.

The first Chromium run at 1440 × 900 recorded one document navigation. Times run from opening the app or clicking a sidebar item to two frames after its active state and visible heading. Background data may still be arriving. Completed API calls include a further 400 ms per page and can cross page boundaries.

| Page | Time (ms) | Completed API calls | JS heap (MiB) |
| --- | ---: | ---: | ---: |
| Overview, cold | 831 | 47 | 11 |
| Options Chain | 404 | 10 | 12 |
| Ask DESK | 90 | 6 | 14 |
| Journal | 379 | 3 | 13 |
| Markets | 72 | 1 | 15 |
| Watchlist | 155 | 11 | 18 |
| Portfolio Manager | 874 | 1 | 14 |
| News | 346 | 3 | 16 |
| Overview, return | 208 | 37 | 17 |

119 API requests completed with a local 95th percentile of 61 ms. Investigate duplicate reads on Overview first and the cost of loading Portfolio on first navigation. Layout duration in the output is cumulative. Heap samples include garbage awaiting collection. Use the separate desk-performance-qa script for repeated tab switches and process memory.
