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

- The only event source is the existing server-side setup scan. A 15-second poll checks fresh unread setup confirmations and invalidations. Contract alerts, portfolio events and economic reminders remain outside this channel.
- Subscription details are encrypted with the existing account store and bound to the signed-in session. The server retains an endpoint fingerprint for uniqueness, a device schedule, the join time, a per-session cursor and the last attempt status. These are excluded from the workspace export. Protected database backups may contain prior records.
- SQLite session deletion removes enrollment immediately, including logout, device revocation and credential resets. A periodic check removes expired sessions from push eligibility without extending them. Browser-level permission can remain after signing out.
- Each delivery attempt contains an empty JSON object, a fixed topic and a 25-second TTL. The provider can observe timing and the recipient endpoint. The service worker checks current authorization on the same origin before showing a fixed, generic lock-screen notice. It ignores all incoming message text. Missing network access, browser suspension or expired authorization can prevent delivery.
- The server applies the last synchronized quiet hours and device time zone at event time and send time. Incomplete schedules pause delivery. The display check also honors temporary mute. Reopen the notification center after a device time zone change or sync failure. A failed sync leaves the previous schedule in effect.
- Each poll consumes new alerts before sending. Events within 30 seconds of an attempt are coalesced. Muted events, stale events and failures are never replayed. HTTP 404 or 410 removes the destination. Other errors expose a generic failure status. Delivery acceptance does not establish that the owner saw the message.
- Only the exact HTTPS origins and paths for FCM, Mozilla Web Push and Apple Web Push in server/desk-push.mjs are accepted. Reject query strings, fragments, credentials and unrecognized ports. Review the transport again on upgrades. The library uses one HTTPS request and rejects redirects. Never log its exceptions or responses, which may include endpoints.

## Review and rollback

Run the isolated tests with node --test tests/desk-push.test.mjs tests/alert-delivery.test.mjs. They use mock delivery, mock worker APIs and an in-memory database. Real provider acceptance, browser lock-screen behavior and platform-specific delivery remain untested. Disable OPENING_BELL_WEB_PUSH and restart the service to stop dispatch. Existing subscriptions remain revocable and session cleanup continues. Keep all database backups.
