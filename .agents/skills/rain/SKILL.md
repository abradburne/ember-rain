---
name: rain
description: Generate, inspect and test Rain models and HTTP routes.
---

# Rain 0.2.0 • Blood 0.0.22

Run `rain help` for JSON discovery. Run `rain inspect` before edits and `rain routes` for the OpenAPI document. Use the local rain skill under .agents/skills/rain.

1. Preview with `rain generate model Restaurant name:string seats:integer open:boolean --dry-run`.
2. Remove --dry-run to write rain_generated.blood atomically. Repeat identical commands safely. Model names are singular PascalCase. URLs use the lowercase name plus s. All fields are required. PUT replaces a whole draft.
3. Run `rain test --json` for isolated in-memory HTTP tests. Run `rain migrate` to apply pending versions to rain.db and `rain serve` for localhost port 3000. First run resolves dependencies with Blood.
4. Edit main.blood or add your own Blood files in namespace app. Call list_restaurants, find_restaurants, save_restaurants and delete_restaurants from domain code. Keep custom logic outside rain_generated.blood. Commit package.lock.
5. Inspect `rain plan` (offline SQL history) and `rain status` (database counts) before `rain migrate`. Append changes with `rain generate add Restaurant seats:integer --dry-run` or `rain generate unique Restaurant name`. Added columns default to zero or empty string. Back up first. Forward only, one migrator at a time. Stop on drift.
6. Generate parents first, then `rain generate model Review restaurant_id:Restaurant body:string`. Inspect relationships for the nested path and typed query. Foreign keys restrict deletion. Unique and reference conflicts return 409.
7. Local development only. Chat profiles are selectable, with no authentication or private rooms. Never expose this server publicly.
