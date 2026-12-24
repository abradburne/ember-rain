# Ember

A local group chat app in [Rain](https://github.com/abradburne/rain) and Blood. See [Campfire alignment](CAMPFIRE.md) for the upstream behaviors and remaining differences.

[Run the dynamic HTTP benchmarks](BENCHMARKS.md) for signed-in HTML, JSON, attachment reads and message writes.

## Start

Preview checks with `rain verify --plan`. Use `rain verify` for a compact verdict after edits. An explicit path like `rain verify rain_client.ts` checks the generated runtime and web contract without running the test suite.

Install Blood 0.0.22 and build Rain from its current main branch. From this checkout run

```sh
rain inspect
rain views --check
rain test --json
rain status
rain migrate
rain dev
```

Back up any existing database before migrating. Use http://127.0.0.1:3000 in separate browser profiles. Register with disposable passwords of at least 12 characters. Enter sends and Shift+Enter inserts a newline.

## Conversations

- **Open rooms** include all accounts, including future registrations. Earlier open rooms gain memberships when migrated.
- **Private rooms** are visible only to selected people. Choose + beside Rooms, select Private and pick members. The creator can edit the roster or change visibility. New members can read earlier messages. Opening a private room shares its entire history.
- **Direct messages** use + beside Directs. Choose one or multiple people. The same participant set always opens the same thread. Choose nobody to write to yourself. Changing a direct's audience or promoting it to a shared room is forbidden.

These are server-enforced access controls. Messages are stored as plaintext in the selected database without end-to-end encryption. Development defaults to open registration. Production requires RAIN_REGISTRATION set to closed, invite or open. In invite mode generate a private single-use code with `rain access invite`. It expires in 24 hours. Use `rain access suspend ID`, `rain access resume ID` and `rain access revoke ID` for account control. This prototype uses loopback HTTP and Blood's pre-alpha, unaudited cryptography. Use test data and restrict access.

## Agent workflow

The public message API and its internal model have different fields. Inspect them separately from this directory.

```sh
rain context find message
rain context route create_messages
rain context model Message
rain verify --plan web_app.blood
rain test --list -k membership
rain test --brief -k membership
```

The client submits room_id and body. The server derives the author and timestamp. For the complete inventory use `rain inspect` and `rain routes`. Edit web.json alongside web_app.blood and run `rain views` after template or public contract changes. Run `rain verify` in a trusted checkout before handoff. A brief test failure can include rerun_argv. Pass the array directly to a process API and keep full test output private. See [Rain's agent guide](https://github.com/abradburne/rain/blob/main/AGENT_WORKFLOWS.md).

- POST /rooms with `{"name":"Design","visibility":"closed","user_ids":[2]}`. PUT /rooms/{id} replaces the name, visibility and selected audience. The signed-in creator stays included.
- POST /directs with `{"user_ids":[2,3]}`. The server adds the current user and deduplicates ids.
- GET /rooms lists only the current user's conversations. Only members can use /rooms/{id}/memberships, /rooms/{id}/messages and the corresponding numeric WebSocket. The membership response includes each current member’s display name alongside id, user_id and room_id. Live refreshes use this roster. The member picker fetches the wider user directory on demand. POST /messages takes room_id and body. The server sets the author and timestamp.
- Each tab opens one multiplexed socket, for example `/live/me,0,42`. /live/0 announces open directory changes. /live/me sends private invalidations only to the affected account. /live/{room_id} rechecks access before delivering a change. Refetch on reconnect. The latest 100 messages are shown.

See AGENTS.md for verification.

## Unread messages and notifications

Run `rain migrate` even on an existing version 12 database. This creates Rain's runtime activity tables. Existing history starts read. No database reset is needed.

The sidebar counts unread messages. Orange badges, the notification list and the tab title indicate alerts. Rooms default to mentions, directs to all messages. Choose Muted to keep unread counts without new alerts. Mention someone using their exact name, e.g. `@Max` or `@{Max Turner}`. Alerts are in-app only. Opening a conversation in a focused, visible tab at the bottom acknowledges the displayed window. When earlier unread messages fall outside the latest 100, use Mark all read explicitly.

- GET /rooms includes activity for the current account only. GET /notifications lists conversations with pending alerts. JSON is the default. Request text/html or HX-Request true for a rendered list.
- PUT /rooms/{id}/read with `{"message_id":42}` acknowledges through a message in that conversation. Sending an older ID is safe. GET requests have no read side effects.
- PUT /rooms/{id}/involvement with `{"preference":"mentions"}` affects future messages. Allowed values are everything, mentions and nothing.
- Refetch on /live/me changes and reconnect. Use same-origin cookies. Never send a recipient identity for read state. Removing a member clears their pending state and preferences.

## Web clients and sessions

Back up the database and drain old listeners before `rain migrate`. Check `rain status` for runtime 4 with ready true. This installs write receipts and preserves accounts. Upgrading from 2 also adds recovery fingerprints. Production now uses `__Host-rain_session` and `__Host-rain_csrf` behind HTTPS, so users sign in again. Changing the cookie name alone does not revoke old sessions. Run `rain access reset --all` while offline to invalidate all sessions, invitations and recovery codes if required. Sessions expire after 30 minutes idle or eight hours total. The default database session provider needs no application encryption key. For the encrypted cookie provider use `RAIN_SESSION_STORE=cookie` with a dedicated random 32-byte secret encoded as 64 hex digits in `RAIN_SESSION_KEY`. It checks the account and active fingerprint in the configured database. Changing that key invalidates existing encrypted sessions. Keep secrets outside source control.

### Recover access

An operator verifies the person’s identity and account ID, then runs `rain access recover ID` privately against the correct database. Keep the JSON and its secret recovery code out of agent prompts, logs and URLs. Deliver the code privately. Reissuing a code replaces the previous one. Use `rain access revoke ID` to cancel it and terminate all sessions.

Use `rain access status ID` from the operator terminal to verify suspension, the number of unexpired grants and whether a recovery code is pending. It never prints an account name, code or cookie. Keep the report private.

While signed out, select **Use a recovery code**. Submit the account name, code and a new password within 15 minutes. Rain consumes the code once, revokes all sessions and requires a new login. Room memberships, messages and attachments stay with the same account. The [operator guide](https://github.com/abradburne/rain/blob/main/OPERATIONS.md#recover-an-account) covers private delivery and the API.

### Browser clients

Rain adds a Content-Security-Policy to HTML responses. It allows same-origin scripts and hashes compiled from static template scripts and the Rain browser helper. Regenerate after changing views/layout.rain. Use event listeners instead of inline HTML handlers.

Use `rain views` to regenerate typed routes, HTML and rain_client.ts from the public web.json. Check with `rain views --check` and `rain client --check`. The client exports api, paths and RainError. The enhanced browser forms and generated client obtain the token from GET /auth/csrf and send X-CSRF-Token on writes including sign-in, recovery and logout. Keep the same browser cookie jar. Sign-in clears the guest seed and logout clears both cookies. Refresh the token after authentication changes. The authenticated `/openapi.json` endpoint identifies the cookie used in this deployment. JSON writes require Content-Type application/json. Room and message validation can return field errors in the 422 response.

## Retry a message after a lost response

The composer keeps the same key in memory for an uncertain send. Choose Retry without editing the draft or changing rooms. A successful send clears the draft before the feed refreshes. Editing the message, switching rooms or reloading the page can start a new intent. Check the conversation first. Native forms carry a hidden `_idempotency` field.

```ts
import { api, newWriteKey } from './rain_client'

const key = newWriteKey()
const draft = { room_id: 7, body: 'Lunch?' }
const send = () => api.create_messages(draft, key)
await send()
```

Call the same `send()` again on a lost response only under the same account and within 24 hours. Keep the same in-memory `WriteKey` from the generated TypeScript client. It pins the CSRF token on first send. A session switch blocks the retry, and a serialized handle cannot be reused. The composer uses `Rain.submit` with the form's own CSRF token and write key. Each new message gets its own key. JSON clients can send one `Idempotency-Key` header with 16–128 ASCII letters, digits, underscores or hyphens. A replay returns the original message with 201 and `Idempotency-Replayed: true`. Native forms redirect with 303. The server rechecks session, CSRF and membership. A changed room or trimmed body under the same account and key, or an unavailable original result, returns 409. Never automatically retry a conflict under a fresh key.

Run `rain context route create_messages` and see [Rain write receipts](https://github.com/abradburne/rain/blob/main/WRITES.md). The key is optional and applies only to text messages. Use the existing upload protocol for attachments. Housekeeping removes expired receipts in batches of 1,000 on the maintenance queue. Run `rain jobs health maintenance` to check worker coverage. Monitor `write_cleanup_lag_seconds` in `rain doctor`.

Use the request ID to inspect `write.state` with `rain explain ID`. For a lost response recovery, `rain replay ID` seeds one synthetic message, then retries against its receipt in memory. For an input conflict, Ember supplies two different valid payloads. Export the case with `rain replay ID --test retry_tests.blood`. The original key and draft remain private.

For a two-listener race test, build with `rain build` and run `node bench/write-retries.mjs` under Node 24 with TypeScript stripping enabled. It checks that a retry cannot cross a session change or restore access revoked while waiting for a lock. Add `--cookie` to use encrypted sessions. Add `--postgres` with PGUSER, PGPASSWORD and PGPORT configured for a disposable local PostgreSQL cluster whose test role can create databases. Each run uses a fresh database and removes it on exit. Set BENCH_CLIENTS from 2 to 128 to change the default of 32.

## Rendering

After updating, run `rain migrate` for Rain's one-time flash table and the message index on (room_id, id). GET /chat/{id} renders an authorized conversation with its latest 100 messages. Every history read checks membership in the SQL statement. SQLite limits the window before joining authors and attachments. PostgreSQL can stop the indexed join after 100 results for the newest page. Both engines use bounded windows for cursor navigation. Ember appends message views to one escaped HTML buffer. The room list, links, registration, login, logout and message posting work without JavaScript. Creating or editing conversations, live updates and read acknowledgements use JavaScript.

Rain's layout owns the persistent browser controller. Page visits preserve sockets and history while updating the selected conversation. The same message and byline components render the initial HTML and live feed fragments. GET /rooms/{id}/messages and GET /notifications still return JSON by default. Send HX-Request true to request HTML. The TypeScript client exposes api.chat(id) for page data. Native form posts use a hidden _csrf token and a 303 redirect. Server-side flash messages expire after five minutes and are consumed by the next page load or visit.

Chat pages and `api.chat(id)` include `props.feed_digest`, the SHA-256 digest of the rendered feed as 64 lowercase hexadecimal characters. Check the client signature with `rain context route chat`. At `/` a signed-out visit has `props: false`. A signed-in account with no rooms gets room_id 0 and a digest for the empty state. Ember calls `Rain.seedFragment` only when a room is selected. The first refresh sends `HX-Request: true` and `X-Rain-Fragment` with that digest, saving a duplicate download if the feed has stayed the same. A new cursor or cleared feed requests the full fragment with `*`. The server rechecks membership and renders the current timeline each time. An identical result returns 204 without a body. New content or a changed unread divider replaces the feed. Losing access clears the feed. Keep these digests out of URLs and logs.

## Jobs and deployment

`rain dev` migrates and runs the web server, scheduler and jobs together. For manual control use `rain serve` after migration, then `rain jobs run chat` and `rain jobs run images`. Each message commits unread state and a chat job with the message ID in one transaction. The same transaction advances conversation order. The worker can safely repeat the update. Hourly maintenance removes expired session, access and flash rows and completed or cancelled jobs older than seven days.

Follow [Rain operations](https://github.com/abradburne/rain/blob/main/OPERATIONS.md) for backups, the local HTTPS proxy and environment. Build with `rain build`. Run `./rain-app migrate` once to initialize existing conversations, then supervise `./rain-app serve` and `./rain-app jobs worker` separately on the same host. Check `./rain-app jobs health chat`, `./rain-app jobs health images` and `./rain-app jobs health maintenance`. Keep registration behind an access gate. For slow storage, use the generated deploy/Caddyfile.transfers with rain-transfer@3101 and rain-transfer@3102 as described in Rain operations. Run rain storage verify against an isolated restore.

## Database and release checks

SQLite at rain.db remains the default. To test PostgreSQL, unset RAIN_DB and inject RAIN_DATABASE_URL for a separate database. Check `rain plan --postgres` and `rain status` before `rain migrate`. This initializes a schema and leaves SQLite data where it is. Run the same web and worker commands with the same environment. Blood's PostgreSQL authentication and TLS are experimental. Keep this installation restricted to testing.

Use `rain deploy --check` for the checked-in Linux templates and `rain release` for the verified binary and manifest. Build on the target platform. Follow [the runbook](https://github.com/abradburne/rain/blob/main/OPERATIONS.md) before installing. Check /_rain/live and /_rain/ready through the configured host. Inspect `rain metrics` for chat backlog and expired maintenance leases. Look up X-Request-ID in the web service JSON events. Keep cookies, URLs, passwords and message text out of logs.

## Attachments and search

Use **+** in the composer, drop a file onto the timeline or paste a file. Confirm the destination and filename before sending. One file creates one message. A draft in the text box stays separate. By default the message transaction saves the file in SQLite or PostgreSQL. With S3 it saves a reference to a verified private object. Existing conversations are indexed when you run `rain migrate`, even if `rain status` shows zero pending model migrations.

Files over 512 KiB and up to 32 MiB use resumable parts. Choose **Pause upload** or reload, then select the same file in the same conversation within 24 hours. Ember resumes from the last confirmed part. If the connection drops while finishing, check the timeline first. Image messages keep their download link while the images queue generates both previews. Run `rain storage explain` for partial uploads and `rain storage explain messages 42` for a specific message.

Use **Search chats** or Cmd/Ctrl+K. Results include messages and filenames across your current rooms and directs. Selecting a result loads the matching window, including older messages. Use Older, Newer or Back to latest to move through history. Historical windows do not automatically acknowledge messages. The room messages API accepts ?cursor=around:42, before:42 or after:42 with a message ID from that room. Use Clear to remove recent queries. File selection and search need JavaScript. The server renders download links for authenticated members, including without JavaScript.

| Route | Contract |
| --- | --- |
| POST /rooms/{id}/uploads | Request an upload with filename, byte_size and lowercase hex SHA-256 checksum. An empty URL selects the relay. |
| POST /rooms/{id}/uploads/resume | Send filename, byte_size and ordered SHA-256 part hashes. Receive token, received and expires. |
| POST /rooms/{id}/uploads/part | Send up to 512 KiB with X-Rain-Upload and Upload-Offset. A verified retry returns the confirmed cursor. |
| POST /rooms/{id}/uploads/complete | Exchange the token for one message after a direct PUT or all parts. |
| GET /attachments/{id}/thumbnail or /preview | Request a private PNG at up to 240 or 800 pixels on the long edge. HTTP 202 while pending. |
| POST /rooms/{id}/attachments | Send 1 byte through 2 MiB as application/octet-stream. X-Rain-Filename is a percent-encoded UTF-8 basename. Returns a message. |
| GET /attachments/{id} | Use the message ID. The server checks current membership before returning a binary download. |
| POST /searches | Send `{"query":"project notes"}`. Returns up to 100 newest visible matches. Positive byte_size identifies files. |
| GET /searches | Returns the current user's ten most recent distinct queries. |
| DELETE /searches | Clears only the current user's search history. |

The composer uses the [Rain storage contract](https://github.com/abradburne/rain/blob/main/STORAGE.md). Local development needs no bucket. For S3, configure the private bucket, credentials and browser CORS as described there. Run `rain migrate`, `rain storage check` and schedule `rain storage prune`. Back up both stores. All app mutations require CSRF. Membership is checked again at completion and on every image request, including cache hits. Originals download as attachments. There is no virus scanning or aggregate quota.

Use the generated client with a signed-in session on a secure origin or localhost.

```ts
import { api, multipart, uploadFile } from "./rain_client"

export function sendFile(room: number, file: File) {
  if (file.size > 524288) return multipart(file, {
    resume: body => api.resumeAttachment(room, body),
    part: (token, offset, body) => api.appendAttachment(room, token, offset, body),
    complete: body => api.completeAttachment(room, body)
  })
  return uploadFile(file, {
    begin: body => api.beginAttachment(room, body),
    complete: body => api.completeAttachment(room, body),
    relay: body => api.uploadAttachment(room, body)
  })
}
```

## Why did a message fail?

Run `rain doctor` and `rain watch --errors`, then reproduce the failure locally. Copy the response’s X-Request-ID into `id` and run the following commands.

```sh
rain explain "$id"
rain watch --trace "$id" --once
rain replay "$id"
```

A CSRF rejection happens before room policy. An accepted message should reach Committed and link to a chat job. Follow an attachment with `rain storage explain` and `rain jobs health images`. See [Rain debugging](https://github.com/abradburne/rain/blob/main/DEBUGGING.md) for recording and retention.

Ember’s debug.blood seeds a disposable self-DM for synthetic message requests. Replay compares status and decisions in SQLite memory. It cannot reproduce real messages, multipart data or an arbitrary room’s history. Edit the fixture for those cases. Run `blood test debug_tests.blood` to check queue isolation and CSRF rejection.

For a public API change, save the original `rain routes` output to a local JSON file first. Run `rain client --compare before.json` against that saved contract, review changed or removed operations, then run `rain verify`. Keep testing membership, CSRF and session behavior separately.
