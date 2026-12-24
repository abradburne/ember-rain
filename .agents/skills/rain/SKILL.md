---
name: rain
description: Develop Ember’s Rain routes, room policies, live updates, views, uploads, workers and release checks.
---

# Locate the change

- Start with `rain context`. Use `rain context model Message` for fields, declared indexes and preload helpers, `rain context route create_messages` for the actual client signature and session requirements. Use `rain inspect` and `rain routes` only for complete inventories.
- Review `rain runtime --check` for generated drift. Compare `rain entrypoint --source` with main.blood and review web_backfill. Check `rain status` for runtime.pending even when model pending is zero. Back up before `rain migrate`.
- Discover matching names with `rain test --list -k TEXT`. Resolve a failed check by code and next. On test failure run rerun_argv as a literal argument array. Use `rain test --json -k TEXT` for full details. Protect raw diagnostics. Scoped verification covers only the supplied paths.

# Chat and access

web.json declares public operations. Set x-rain-route on custom handlers. In web_app.blood use typed_route, web_allowed and server-controlled fields. Check authorization before reads, inside write transactions and after slow storage work. Never change a direct audience. Topic 0 is the public directory, /live/me follows the session and positive topics require membership.

Commit message, attachment, search index, unread state, job and live_change together. Keep read state and preferences scoped to the member. Test read-through ordering, mute, revocation and DM reuse. Exercise invitations, removal and denied subscriptions with WebTests and three isolated browser sessions. Raw model tests bypass policy. Use two RAIN_PORT values on one test database for cross-process updates.

For create_messages reuse one random Idempotency-Key per send, account, room and trimmed body for up to 24 hours. Keep the generated WriteKey object in memory. Use Rain.submit with the original form token. Keep receipt creation, insertion and alerts in write_once under the room lock. Test duplicate delivery, 409, rollback, membership loss and maintenance in write_tests.blood. Run node bench/write-retries.mjs against a disposable build. Keep keys and drafts out of logs.

Test session expiry, suspension and revocation. Operators can check suspension, grants and pending recovery with `rain access status ID`. Verify identity privately before `rain access recover ID`. The single-use code expires in 15 minutes. Keep codes and invitations out of arguments, URLs, logs and transcripts.

# Views and clients

Edit views/*.rain and the persistent controller in views/layout.rain. Bind text via {@name} or textContent and compose compiled Markup with {+slots}. Run `rain views` after editing views or web.json. Commit rain_views.blood and rain_client.ts. Compare `rain client --compare BASELINE.json` and check view signatures with `rain views --check`. Use the generated API or fetch /auth/csrf with the same cookies and send X-CSRF-Token. Verify /chat/{id} as a document, HX-Request and X-Inertia. Recheck authorization before conditional fragment responses. Test unchanged feeds, removal and delayed replies. Check forms with JavaScript disabled, _csrf and same-origin Referrer-Policy.

# Jobs, files and diagnostics

Use `rain dev` locally or `rain serve` with separate workers. Edit models.blood and jobs.blood. Pass only IDs. Test competing workers and out-of-order completion. Use `rain content` for limits, storage.blood for adapters and `rain storage explain messages ID` for variants. Test binary round trips, resume after lost acknowledgement, rollback, expiry, member removal and cached variants. Scope search before limiting results. Keep grant URLs and upload headers private.

Use `rain doctor`, `rain watch --once --errors`, `rain explain ID` and `rain replay ID --test`. Edit debug.blood for synthetic fixtures. Test with disposable databases and buckets.

# Release

Run blood lint on edited Blood files. SQLite is default. Compare BENCH_CHECKPOINT_PAGES using node bench/http.mjs and measure p99 and disk space. For PostgreSQL set only RAIN_DATABASE_URL and review `rain plan --postgres`. Verify deployment templates, `rain release`, probes, metrics, queue health and isolated restore via `rain storage verify`. See README.md and BENCHMARKS.md.
