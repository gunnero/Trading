# Exchange breadth and market internals

Overview → Watchlist breadth shows coverage of the selected watchlist independently from the optional exchange data below it. Desk never calculates TICK, ADD or TRIN from that watchlist.

For one-time review, open **Review a local exchange snapshot** and select an authorized JSON file. The browser reads the file locally and discards it when you clear it or close Watchlist breadth. For automatic updates an operator can set `OPENING_BELL_INTERNALS_FILE` to the absolute path of a regular file readable by the application. Keep it outside the web root and replace it atomically. Desk accepts no user-supplied paths or remote URLs. It reads the file through an authenticated endpoint every 15 seconds while the panel is open and visible.

No exchange subscription, symbol mapping or data rights are supplied. The publisher must confirm rights for this use and the exact exchange universe and field mappings. The declarations in the file are publisher assertions. Desk checks field consistency and session timing but cannot verify licenses. Never include account data, credentials or API keys.

## JSON object format

Maximum file size is 8192 bytes. Each snapshot contains one exchange, one observation time and at least one reading. All timestamps refer to the observation at source, including when delivery is delayed.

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

An old regular-session reading stays labeled old after two minutes. After the close the panel identifies the last session. A new regular session invalidates previous readings. Missing, inconsistent or unsupported records show as unavailable. No subscriptions, broker connections or order controls are changed.
