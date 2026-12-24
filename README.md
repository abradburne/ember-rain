# Ember

A local room chat app built with [Rain](https://github.com/abradburne/rain) and Blood. Inspired by [Campfire](https://github.com/basecamp/once-campfire).

## Start

Install Blood 0.0.22 and build Rain from its current main branch. In this checkout run

```sh
rain views --check
rain test --json
rain migrate
rain serve
```

Open http://127.0.0.1:3000 in two separate browser profiles. Create accounts using disposable passwords of at least 12 characters. Create a room in one profile, then join from the other. Enter sends and Shift+Enter adds a line.

## Access model

Accounts are open for local registration. Signed-in users can browse the directory and join any room. Only members may read, send or subscribe to messages in a room. Rooms are **open to join**. There are no private rooms. The server sets author, owner and timestamp. Room creation and initial membership commit together. Live topic 0 refreshes the directory. Room ids select membership-protected updates. Clients refetch the latest 100 messages on notification. User and room listings are capped at 100.

## Development

Run `rain inspect` to see the underlying models. Use `rain routes` for the API actually exposed. The public surface is narrower than generated CRUD. Work in web_app.blood, web.json and views/*.rain. Rebuild with `rain views`. See AGENTS.md for verification.

This app uses loopback HTTP, local SQLite and Blood's pre-alpha, unaudited cryptography. Keep it local. Do not use real passwords or sensitive data.
