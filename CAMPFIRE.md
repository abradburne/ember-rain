# Campfire alignment

Checked against [basecamp/once-campfire at 2581117](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/README.md). This is a behavioral comparison with the Rails implementation. Ember uses Blood and Rain, with server-rendered HTML, JSON endpoints and WebSocket invalidations.

| Upstream behavior | Ember verification |
| --- | --- |
| [Open room grants](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/models/rooms/open.rb) and [new user grants](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/models/user.rb) | Open rooms include existing and future accounts. The upgrade test covers preexisting rows. |
| [Closed rooms](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/controllers/rooms/closeds_controller.rb) | Selected-only visibility, member events, creator roster edits and open/closed conversion. privacy_tests.blood checks revoked readers. |
| [Direct creation](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/controllers/rooms/directs_controller.rb) and [exact set lookup](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/models/rooms/direct.rb) | Include the sender, normalize the set and create under an immediate write transaction with a unique key. Pairs, groups and self-conversations are distinct. |
| [Direct isolation](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/test/controllers/rooms/closeds_controller_test.rb) and [open conversion tests](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/test/controllers/rooms/opens_controller_test.rb) | Neither a direct creator nor another participant can change the audience. Model routes outside the explicit policy are blocked. |
| [Membership and message behavior](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/models/room.rb) | Actual HTTP and socket checks use membership. The application refetches messages on invalidation. |
| [Unread recipients](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/models/room.rb) and [direct defaults](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/models/rooms/direct.rb) | Exclude sender, preserve the first pending message, default to mentions in shared rooms and everything in directs. |
| [Involvement](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/models/membership.rb) and [alert targeting](https://github.com/basecamp/once-campfire/blob/2581117b9a4e02200b33a02a711bdaecfa89e510/app/models/room/message_pusher.rb) | Muting leaves unread counts intact. Per-account pending alerts survive reloads. Removal clears state. |

## Differences to retain in planning

- Campfire has administrator roles, room creation settings, creator self-removal, room deletion and participant deletion of directs. Ember has no administrative role or deletion. The creator stays in a shared room.
- Ember acknowledges through a displayed message in a focused tab instead of equating a socket connection with reading. It keeps both first and latest unread IDs for directs and shared rooms. Directs sort by the latest processed message on directory fetch. Shared rooms sort by creation. The latest 100 messages are available. Ember uses plain-text mentions, has no invisible involvement level and delivers alerts in-app only.
- Search, rich attachments, boosts, bots, moderation, email and push are outstanding. Registration remains open. Production mode requires an external HTTPS proxy and a single web process.
- This comparison covers source and upstream tests. Campfire's Ruby suite was not run.

When updating this baseline, inspect the upstream room models, controller scopes and tests at the new SHA. Extend privacy_tests.blood first. Recheck concurrent open requests for the same DM, access after removal, membership changes in three isolated browsers and mobile rendering. Do not copy app-specific logic into Rain.
