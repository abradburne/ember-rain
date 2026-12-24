---
name: rain
description: Develop and test Ember's private rooms, direct messaging, policies and Rain templates.
---

# Ember agent guide

Read README.md and CAMPFIRE.md before changing the app. Use Blood for server code and compile views with the Rain CLI. Keep the framework in its own repository.

- Discover schema with `rain inspect`, public endpoints with `rain routes`, and pending versions with `rain status`. Run `rain migrate` before serving. Keep rain.db and its sidecars out of Git.
- Edit views/chat.rain and views/signin.rain. Bind user text via {@name} or textContent. Run `rain views` and commit rain_views.blood. Avoid manually editing generated files.
- web_app.blood owns authorization. Keep web.json in sync. Use session-derived identities, server timestamps and membership checks on both reads and writes. Topic 0 carries public directory invalidations. /live/me is bound to the signed-in user. Positive topics require membership. Never change a direct audience.
- Run `rain views --check`, `rain test --json`, `blood check` and `blood lint privacy_tests.blood main.blood web_app.blood chat.blood rain_web.blood rain_views.blood rain_generated.blood`. Raw model lifecycle tests bypass the live policy. Use WebTests for authenticated HTTP checks. Verify private invitations, outsider denial, removal, reverse-order DM reuse and live messages using three isolated browser sessions.
- Use disposable accounts on http://127.0.0.1:3000 only. Do not commit credentials or server logs.
- Keep notification preferences and read state scoped to the session and membership. Test read-through ordering, mute, revocation and escaped HTML alongside JSON. Run rain migrate even when only web runtime tables changed.
- Use typed_route in policy and handlers. Define new custom operations with x-rain-route in web.json. Commit rain_client.ts and rain_views.blood. Run rain client --check. Use the generated api or fetch /auth/csrf with the same cookies and pass X-CSRF-Token for writes. Never log secrets.
- Check the JSON signatures from rain views --check. Compose compiled {+slots} and escaped {@text}. The persistent controller is in views/layout.rain. Verify /chat/{id} in document, HX-Request and X-Inertia modes. Exercise native forms with JavaScript off and a hidden _csrf. Keep the HTML Referrer-Policy same-origin for Origin validation.
- Use rain dev for inline jobs or rain serve and rain jobs run chat to step through work. Read rain jobs schedules, status and list before replay. Check both chat and maintenance with jobs health in production. See README.md for deployment.
- Edit models.blood and jobs.blood. Keep message, unread state and enqueue in one transaction. Pass IDs only and check out-of-order execution. Run data_tests.blood through rain test --json. Verify rain models --source and rain jobs --source against generated files.
- SQLite is default. Use only RAIN_DATABASE_URL for PostgreSQL. Never log it. Compare rain plan --postgres and rain status before migrating a disposable database. Test with competing workers. Check rain ready, rain metrics, rain deploy --check and rain release. Verify /_rain/ready and correlate X-Request-ID with structured request events.
- Check rain content and compare rain content --source to rain_content.blood. Keep bytes, index, unread state and job in the same message transaction. Recheck membership on downloads and scope search in SQL. Run content_tests.blood. Test removal, rollback, operator words, binary round trips and migration backfill.
- Discover storage limits via `rain content` and counts via `rain storage`. Edit storage.blood for provider bindings. Compare `rain storage --source` with rain_storage.blood. Test relay and direct upload, replay, membership removal and cached images. Use disposable buckets for prune tests and keep signed URLs and tokens out of logs.
- Inspect `rain storage explain` for interrupted uploads and `rain storage explain SPACE ID` for preview state. Check `rain jobs health images`. Test resume after a lost acknowledgement, removal, expiry and rollback. Verify 202 before worker execution and cached responses after. Treat X-Rain-Upload as a secret.
- Start with rain doctor, rain watch --once --errors and rain explain ID. Inspect linked chat and image jobs. Run rain replay ID and check both status and stages. Use rain replay ID --test to export a regression case. Edit debug.blood for synthetic fixtures and compare rain debug --source with rain_debug.blood. Never include real message text or credentials.
- Inspect rain status for runtime.pending even when model pending is zero. Compare rain entrypoint --source with main.blood and review web_backfill before migration. Test registration policy, expiry, suspension and socket invalidation with disposable accounts. Never print invitation secrets in diagnostics.
- Check rain runtime --check and review entrypoint drift. Record live_change(topics,accounts) inside the database transaction. Test two listeners on separate RAIN_PORT values with the same database, including denied subscriptions and membership removal. Check rain storage verify on an isolated restore.
