# Exchange breadth and market internals

Overview → Watchlist breadth and Markets → Participation separate the selected watchlist from exchange data. The watchlist chart uses coverage from the current tab. Each exchange chart uses a separate source and session. Desk never calculates TICK, ADD or TRIN from that watchlist.

For one-time review, open **Review a local exchange snapshot** and select an authorized JSON file. The browser reads the file locally and discards it when you clear it or close Watchlist breadth. For automatic updates an operator can set `OPENING_BELL_INTERNALS_FILE` to the absolute path of a regular file readable by the application. Keep it outside the web root and replace it atomically. Desk accepts no user-supplied paths or remote URLs. It reads the file through an authenticated endpoint every 15 seconds while the panel is open and visible.

No exchange subscription or data rights are supplied with Desk. The publisher must confirm rights for this use and the exact exchange universe and field mappings. The declarations in the file are publisher assertions. Desk checks field consistency and session timing but cannot verify licenses. Never include account data, credentials or API keys.

## Opt-in IBKR monitoring

Choose NYSE or NASDAQ and select **Monitor with IBKR** to request up to three streaming data lines during regular hours. This uses the existing loopback TWS configuration with client ID offsets 8 for NYSE and 9 for NASDAQ. It makes no account, order, regulatory snapshot or subscription changes. No stream starts on a page visit. Selecting **Stop monitoring**, hiding the tab or leaving the page stops polling. A stream with no readers closes within 25 seconds.

The [IBKR market indicator reference](https://www.interactivebrokers.com/docs/tws-api/contracts/market-indicators) and [market statistics FAQ](https://www.interactivebrokers.com/support/faq/content/see-market-statistics-via-api-52490332) supply these mappings for USD index contracts. For NYSE use the NYSE suffix and exchange. For NASDAQ use the NASD suffix on NASDAQ. TICK and TRIN use the last price. ADD subtracts the declining issue count from the advancing count on AD, using ask and bid respectively. Because the references differ on size fields, this integration leaves unchanged issues and total coverage unavailable. Exchange VWAP and EMA coverage require an authorized file with those measurements.

Each request needs an explicit live data mode. The browser shows receipt times and omits fields older than 90 seconds. ADD requires both counts within 30 seconds of each other. A permission denial such as 354 makes that request unavailable. When all three requests fail, monitoring stops for the session in this process. No delayed readings or inferred prices replace the missing data.

## Session history

One JSON object can contain up to 8,192 bytes. A JSON array can contain up to 1,600 objects within 1 MiB. Use a single source, exchange, regular session and EMA interval per file, with unique timestamps. Every object requires its own mapping and authorization declarations. A validation error rejects the entire file. A local file may describe a past session within the supported calendar. The server file must describe the latest opened session.

The chart spans actual market hours, showing gaps over two minutes. Use the slider or arrow keys to inspect samples. The local chart retains the full reviewed series. Server histories retain the latest observed sample per minute in memory while the process runs. No history is reconstructed for unseen periods. Restarting the service clears these in-memory observations. The configured file can restore the current session if it contains the original timestamped readings.

## JSON object format

Each snapshot contains one exchange, one observation time and at least one reading. All timestamps refer to the observation at source, including when delivery is delayed.

| Field | Required value |
| --- | --- |
| source | Public provider label, 1–60 ASCII letters, digits, spaces, dots, hyphens, ampersands or underscores. Start with a letter or digit. |
| authorized, mapped | Both JSON booleans must be true. |
| exchange | NYSE or NASDAQ. |
| observedAt | UTC timestamp with seconds and Z suffix during regular market hours, no later than the current time. |
| sessionDate | YYYY-MM-DD, matching the latest opened New York regular session. |
| delaySeconds | Integer 0–86400 giving the publisher's stated delay. |
| tick, add, trin | Optional. Signed integer uptick minus downtick count, signed integer advancing minus declining count, positive numeric Arms index. Zero counts remain zero. Omit missing fields or use null. |
| breadth | Optional object of integer counts advancing, declining, unchanged, total for the same universe. Total must equal the sum and be positive. ADD must agree if supplied. |
| breadth.vwap, breadth.ema9, breadth.ema21 | Optional objects of integer counts above and covered. Coverage can differ by indicator. The publisher supplies actual participation counts, with VWAP reset at session open. |
| breadth.frame | Required with either EMA. Use 2m, 5m, 15m, 30m, 1h, 4h or D. |

An old regular-session reading stays labeled old after two minutes. After the close the panel identifies the last session. A new regular session invalidates previous readings. Missing, inconsistent or unsupported records show as unavailable. Reviewing files never starts an IBKR connection.
