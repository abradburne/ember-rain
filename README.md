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
