# Ember agent guide

Read README.md and CAMPFIRE.md for app behavior. Keep framework changes in Rain. Use Blood for server code and Rain for generated files. Start with `rain context find message` or `rain help COMMAND`. Read the relevant section of [.agents/skills/rain/SKILL.md](.agents/skills/rain/SKILL.md).

Trust the signed-in account, server timestamps and current membership. Protect private room and direct-message audiences. Use disposable accounts on loopback. Keep credentials, logs, rain.db and sidecars out of Git.

Plan checks with `rain verify --plan`. Use `rain test --brief -k TEXT` while iterating and `rain verify` in a trusted checkout before handoff. Report checks run and any remaining gaps.
