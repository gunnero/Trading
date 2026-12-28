# Web Push administration

The standalone HTTPS server defaults to disabled. The server uses web-push 4.0.0. No provider credentials, subscription, permission grant or signed message is included. Vite and test mode do not enroll devices.

## Configuration after approval

Keep VAPID material outside the repository in the protected service configuration. The administrator supplies a matching public and private key pair and an approved contact. The contact is disclosed to the push provider.

| Setting | Purpose |
| --- | --- |
| OPENING_BELL_WEB_PUSH | Explicitly set to 1 to enable the feature |
| OPENING_BELL_PUSH_SUBJECT | Approved mailto contact |
| OPENING_BELL_PUSH_PUBLIC | Uncompressed 65-byte VAPID public key, unpadded base64url |
| OPENING_BELL_PUSH_PRIVATE | Confidential 32-byte VAPID private key, unpadded base64url |

The authenticated owner enables server-side monitoring in the notification center. Each supported device must separately opt in to background setup alerts and accept the browser permission prompt. Only the signed-in device session is enrolled. Revocation is available there and via session removal. If a browser or administrator changes the VAPID pair, revoke the old subscription and enroll again.

## Delivery and privacy boundaries

- The only automatic event source is the server-side setup scan. A 15-second poll checks fresh unread setup confirmations and invalidations. Contract alerts, portfolio events and economic reminders remain outside this channel.
- Subscription details are encrypted with the existing account store and bound to the signed-in session. The server retains an endpoint fingerprint for uniqueness, a device schedule, the join time, a per-session cursor and the last attempt status. These are excluded from the workspace export. Protected database backups may contain prior records.
- SQLite session deletion removes enrollment immediately, including logout, device revocation and credential resets. A periodic check removes expired sessions from push eligibility without extending them. Browser-level permission can remain after signing out.
- Each delivery attempt carries a random correlation ID and a 25-second TTL. Desk omits the optional Topic header for Apple Web Push. Other supported providers receive separate topics for tests and setups. The provider can observe timing and the recipient endpoint. The service worker checks current authorization on the same origin before showing a fixed, generic lock-screen notice. It ignores all incoming message text. Missing network access, browser suspension or expired authorization can prevent delivery.
- The server applies the last synchronized quiet hours and device time zone at event time and send time. Incomplete schedules pause delivery. The display check also honors temporary mute. Reopen the notification center after a device time zone change or sync failure. A failed sync leaves the previous schedule in effect.
- Each poll consumes new alerts before sending. Events within 30 seconds of an attempt are coalesced. Muted events, stale events and failures are never replayed. HTTP 404 or 410 removes the destination. Other errors expose a generic failure status. Delivery acceptance does not establish that the owner saw the message.
- Only the exact HTTPS origins and paths for FCM, Mozilla Web Push and Apple Web Push in server/desk-push.mjs are accepted. Reject query strings, fragments, credentials and unrecognized ports. Review the transport again on upgrades. The library uses one HTTPS request and rejects redirects. Never log its exceptions or responses, which may include endpoints.

## Diagnostics and browser behavior

Open Notification center → Manage monitoring and delivery → Background setup alerts. **Send test notification** requires an active, matching enrollment and an explicit click. It works outside market hours and with monitoring paused. The server accepts one test per minute per session and enforces both the saved and submitted mute schedules. It leaves real setup cooldowns, cursors and unread counts unchanged.

**Delivery history** keeps the latest 30 setup batches and tests for this session in the account database. It starts on upgrade. A row records the time, message type, opaque attempt ID, optional setup sequence, provider outcome and optional browser result. No symbol, quote, raw provider error, message text, subscription or credential is copied into history. Explicit revocation or session deletion clears history. An expired provider destination is removed while preserving its failure reason. A pending attempt can remain unconfirmed if processing stops mid-send.

- Provider acceptance means the push service accepted the request. The worker separately reports whether the browser accepted the display call, rejected it or suppressed it after a fresh authorization check. A missing receipt means display is unknown. Only the owner can verify seeing a banner.
- Desk compares a session-bound digest of the browser subscription with its enrolled device when returning to the page. The browser remembers only a boolean for expected enrollment. Permission alone cannot restore a lost subscription. An exclamation mark on the bell points to an explanation in Notification center. Select **Check again** after resolving a connection problem. Re-enrollment and replacing an expired subscription require consent.
- The worker leaves the active page in place when an update installs. It displays authorized pushes even with a visible Desk tab. A healthy enrollment takes precedence over local setup banners, with sounds and other event types unchanged. [WebKit requires a visible notification for received pushes](https://webkit.org/blog/12945/meet-web-push/). Revocation, stale signals, quiet hours and unavailable authorization still prevent display. Repeated missed displays can affect Safari enrollment.

## Review and rollback

Run the isolated tests with node --test tests/desk-push.test.mjs tests/alert-delivery.test.mjs. They use mock delivery, mock worker APIs and an in-memory database. After a build, run node scripts/push-qa.mjs in an isolated environment for Chromium, WebKit and Firefox. These fixtures replace the browser subscription and transport. Verify actual delivery separately on an enrolled device. An approved rollback can redeploy the previous code with a forward revert. Leave the additive history table, index and cleanup trigger intact. Retain all backups and current account state. Do not restore the database merely to revert code. Keep all database backups.

The optional delayed test uses one 15-second server timer per signed-in session. It gives the owner time to lock a phone or switch apps. The server checks enrollment and quiet hours again before sending. Removing or replacing enrollment, ending the session or restarting Desk cancels the test. It shares the immediate test cooldown and leaves the automatic setup cursor untouched.
