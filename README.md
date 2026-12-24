# Ember

A local group chat app in [Rain](https://github.com/abradburne/rain) and Blood. See [Campfire alignment](CAMPFIRE.md) for the upstream behaviors and remaining differences.

## Start

Install Blood 0.0.22 and build Rain from its current main branch. From this checkout run

```sh
rain inspect
rain views --check
rain test --json
rain status
rain migrate
rain serve
```

Back up any existing database before migrating. Use http://127.0.0.1:3000 in separate browser profiles. Register with disposable passwords of at least 12 characters. Enter sends and Shift+Enter inserts a newline.

## Conversations

- **Open rooms** include all accounts, including future registrations. Earlier open rooms gain memberships when migrated.
- **Private rooms** are visible only to selected people. Choose + beside Rooms, select Private and pick members. The creator can edit the roster or change visibility. New members can read earlier messages. Opening a private room shares its entire history.
- **Direct messages** use + beside Directs. Choose one or multiple people. The same participant set always opens the same thread. Choose nobody to write to yourself. Changing a direct's audience or promoting it to a shared room is forbidden.

These are server-enforced access controls. Messages are stored in plain SQLite without end-to-end encryption. Registration is open. This prototype uses loopback HTTP and Blood's pre-alpha, unaudited cryptography. Keep it local and use test data.

## Agent workflow

Use `rain routes` for the public API and `rain inspect` for internal models. Use `rain plan` for migration SQL. Update web.json when editing web_app.blood. Run `rain views` after template or contract changes.

- POST /rooms with `{"name":"Design","visibility":"closed","user_ids":[2]}`. PUT /rooms/{id} replaces the name, visibility and selected audience. The signed-in creator stays included.
- POST /directs with `{"user_ids":[2,3]}`. The server adds the current user and deduplicates ids.
- GET /rooms lists only the current user's conversations. Only members can use /rooms/{id}/memberships, /rooms/{id}/messages and the corresponding numeric WebSocket. POST /messages takes room_id and body. The server sets the author and timestamp.
- /live/0 announces open directory changes. /live/me sends private invalidations only to the affected account. /live/{room_id} rechecks access before delivering a change. Refetch on reconnect. The latest 100 messages are shown.

See AGENTS.md for verification.

## Unread messages and notifications

Run `rain migrate` even on an existing version 12 database. This creates Rain's runtime activity tables. Existing history starts read. No database reset is needed.

The sidebar counts unread messages. Orange badges, the notification list and the tab title indicate alerts. Rooms default to mentions, directs to all messages. Choose Muted to keep unread counts without new alerts. Mention someone using their exact name, e.g. `@Max` or `@{Max Turner}`. Alerts are in-app only. Opening a conversation in a focused, visible tab at the bottom acknowledges the displayed window. When earlier unread messages fall outside the latest 100, use Mark all read explicitly.

- GET /rooms includes activity for the current account only. GET /notifications lists conversations with pending alerts. JSON is the default. Request text/html or HX-Request true for a rendered list.
- PUT /rooms/{id}/read with `{"message_id":42}` acknowledges through a message in that conversation. Sending an older ID is safe. GET requests have no read side effects.
- PUT /rooms/{id}/involvement with `{"preference":"mentions"}` affects future messages. Allowed values are everything, mentions and nothing.
- Refetch on /live/me changes and reconnect. Use same-origin cookies. Never send a recipient identity for read state. Removing a member clears their pending state and preferences.
