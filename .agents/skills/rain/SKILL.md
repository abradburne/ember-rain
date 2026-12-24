---
name: rain
description: Develop and test Ember's Rain policies, templates and real-time room updates.
---

# Ember agent guide

Read README.md before changing the app. Use Blood for server code and compile views with the Rain CLI. Keep the framework in its own repository.

- Discover schema with `rain inspect`, public endpoints with `rain routes`, and pending versions with `rain status`. Run `rain migrate` before serving. Keep rain.db and its sidecars out of Git.
- Edit views/chat.rain and views/signin.rain. Bind user text via {@name} or textContent. Run `rain views` and commit rain_views.blood. Avoid manually editing generated files.
- web_app.blood owns authorization. Keep web.json in sync. Use session-derived identities, server timestamps and membership checks on both reads and writes. Topic 0 carries directory invalidations. Other topics require membership.
- Run `rain views --check`, `rain test --json`, `blood check` and `blood lint main.blood web_app.blood chat.blood rain_web.blood rain_views.blood rain_generated.blood`. Raw model lifecycle tests bypass the live policy. Verify signing in, denied access before joining, two-way live updates and logout using two isolated browser sessions.
- Use disposable accounts on http://127.0.0.1:3000 only. Do not commit credentials or server logs.
