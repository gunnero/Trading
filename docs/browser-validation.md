# Browser and device checks

Run the scripts from a built local checkout. They start their own loopback servers with temporary workspaces. The gesture and route checks use synthetic market data. Keep provider credentials and real workspaces out of test environments.

| Check | Scope |
| --- | --- |
| `node scripts/desk-routes-qa.mjs` | A signed-in fixture with two journal sources. Covers 38 routes at desktop, tablet and two phone widths, including 320 CSS pixels with an enlarged root font. Checks page overflow, visible control names, duplicate IDs, internal hashes, external URL structure and unfinished copy. |
| `node scripts/interface-qa.mjs` | Shared control typography, heading size, field sizing and table number styles on dark desktop and light phone layouts. |
| `node scripts/mobile-workflow-qa.mjs` | Tab order, drawer focus, modal focus return, search, five dialogs at four widths, chart readings, drawing and undo, page restoration and retained contract selection. Chromium also tests two-finger zoom and drag. |
| `node scripts/daily-workflow-qa.mjs` | Keyboard navigation and the core journey from Overview through Ask DESK and journal review. |
| `node scripts/desk-performance-qa.mjs` | Poll timing, delayed replies, navigation counts and memory sampling on supported hosts. |
| `node --test tests/visible-poll.test.mjs` | Simulated time with short and long absences, interrupted reads, online events and cached document restores in both browser event orders. |

The shared browser launcher uses Chromium by default. Set `DESK_ENGINE` to `webkit`, `firefox`, `chrome` or `msedge` to select another installed engine or channel. Optional paths for compatible Playwright builds are `DESK_WEBKIT` and `DESK_FIREFOX`. A missing browser causes a launch failure. Scripts using Chromium's developer protocol require a Chromium build.

## Device acceptance

On Safari with the owner’s usual zoom level, open a contract and switch to a second tab, then another application. Return after a short absence and again after a longer interruption. The selected contract, scroll position and unsent draft should remain. Quotes should show age or temporary unavailability until current readings arrive. Check the same behavior with a temporary network interruption.

On an iPhone and an iPad, test portrait and landscape, browser zoom and larger system text. When the chart is inactive, dragging should scroll the page. Activate interaction to zoom or pan, then enter Crosshair and step through visible candles by touch and keyboard. Turn on VoiceOver and verify the changing timestamp and values are announced. Confirm that opening and closing a dialog returns focus to its trigger and the bottom bar leaves the final row reachable.

Exercise signed-in and locked screens, unavailable providers, empty holdings and accounts with data where authorized. Avoid live orders. Provider availability, external destination responses and native browser or assistive technology behavior need separate verification.
