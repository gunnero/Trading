# Browser and device checks

Run the scripts from a built local checkout. They start their own loopback servers with temporary workspaces. The gesture and route checks use synthetic market data. Keep provider credentials and real workspaces out of test environments.

| Check | Scope |
| --- | --- |
| `node scripts/desk-routes-qa.mjs` | A signed-in fixture with two journal sources. Covers 38 routes at desktop, tablet and two phone widths, including 320 CSS pixels with an enlarged root font. Checks page overflow, visible control names, ARIA references, duplicate IDs, internal hashes, external URL structure and unfinished copy. |
| `node scripts/interface-qa.mjs` | Shared control typography, heading size, field sizing and table number styles on dark desktop and light phone layouts. |
| `node scripts/mobile-workflow-qa.mjs` | Tab order, drawer focus, modal focus return, search, six dialogs at five widths with enlarged root text, keyboard readings, browser zoom shortcuts, drawing and undo, page restoration and retained contract selection. Chromium also tests two-finger zoom and drag, including prevention of accidental drawing during a pinch. |
| `node scripts/daily-workflow-qa.mjs` | Keyboard navigation and the core journey from Overview through Ask DESK and journal review. |
| `node scripts/desk-performance-qa.mjs` | Poll timing, delayed replies, navigation counts and memory sampling on supported hosts. |
| `node --test tests/visible-poll.test.mjs` | Simulated time with short and long absences, interrupted reads, online events and cached document restores in both browser event orders. |

The shared browser launcher uses Chromium by default. Set `DESK_ENGINE` to `webkit`, `firefox`, `chrome` or `msedge` to select another installed engine or channel. Optional paths for compatible Playwright builds are `DESK_WEBKIT` and `DESK_FIREFOX`. A missing browser causes a launch failure. Scripts using Chromium's developer protocol require a Chromium build.

## Device acceptance

Use Settings → Workspace → Signed-in workflow checks. Record observations in the same tab, including normal sign-in, Key Levels after refresh, read-only Transfers and conditional controls. The 19 checks are local to that browser session. An older checklist starts new observations as pending. Mark unavailable checks as skipped. The sanitized download contains only the context and outcomes. Review it locally before sharing.

On desktop, open Chart navigation and turn on Crosshair. Tab to the reading controls. Check arrow keys, Home, End and Escape with the keyboard and a screen reader. Confirm the focused chart leaves browser zoom and history shortcuts available.

On Safari with the owner’s usual zoom level, open a contract and switch to a second tab, then another application. Return after a short absence and again after a longer interruption. The selected contract, scroll position and unsent draft should remain. Quotes should show age or temporary unavailability until current readings arrive. If a connection drops naturally, check the same behavior when it returns. Leave live connections untouched.

On an iPhone and an iPad, test portrait and landscape, browser zoom and larger system text. When the chart is inactive, dragging should scroll the page. Activate interaction to zoom or pan, then enter Crosshair and step through visible candles by touch and keyboard. Turn on VoiceOver and verify the changing timestamp and values are announced. Confirm that opening and closing a dialog returns focus to its trigger and the bottom bar leaves the final row reachable.

Exercise signed-in and locked screens, unavailable providers, empty holdings and accounts with data where authorized. Avoid live orders. Provider availability, external destination responses and native browser or assistive technology behavior need separate verification.
