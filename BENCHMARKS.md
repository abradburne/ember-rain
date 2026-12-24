# Dynamic HTTP benchmarks

[Background SQLite backfill](bench/BACKFILL.md) covers sustained writes, synchronization, process recovery and the experimental worker build.

[SQLite engine and latest-room benchmarks](bench/SQLITE.md) compare the updated query and local Blood patch with the pinned baseline.

[Message retries under contention](bench/WRITE_MEASUREMENTS.md) covers the 128-client races, worker latency and the allocation cost of ordinary writes.

[Paired room history and rendering results](bench/READS.md) cover both the gains on large rooms and the small-room latency cost.

## Sustained Ember traffic

An Apple M4 Max running a release server and Node 24.20.0 on loopback, using the Data volume for all databases in this section. One signed-in account, one private conversation, 100 messages, tracing off, no TLS, no worker or connected peers. Each cell is one run on a fresh database. Writes ran for 30 seconds, reads for 15. All 799,063 measured requests passed. The earlier three-second measurements below used a different volume.

| Clients | Method | WAL pages | Requests/s | p50 ms | p95 ms | p99 ms | Worst ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 32 | POST /messages | 1000 | 1328 | 25.7 | 47.09 | 55.85 | 434.66 |
| 32 | POST /messages | 8192 | 2620 | 7.44 | 53.39 | 75.69 | 360.94 |
| 64 | POST /messages | 1000 | 1571 | 35.95 | 60.32 | 84.31 | 181.66 |
| 64 | POST /messages | 8192 | 3417 | 13.5 | 57.26 | 68.14 | 97.49 |
| 128 | POST /messages | 1000 | 1648 | 72.66 | 97.3 | 106.09 | 126.78 |
| 128 | POST /messages | 8192 | 3371 | 27.87 | 77.19 | 93.61 | 157.95 |
| 32 | GET /rooms/1/messages | 1000 | 8430 | 3.71 | 4.17 | 7.5 | 14.36 |
| 64 | GET /rooms/1/messages | 1000 | 8423 | 7.55 | 7.93 | 14.99 | 19.16 |
| 128 | GET /rooms/1/messages | 1000 | 8466 | 15.28 | 15.7 | 16.05 | 42.12 |

Increasing the automatic checkpoint threshold from 1,000 to 8,192 pages roughly doubled write throughput here. At 32 clients p99 got worse. At 64 and 128 it improved. Larger WALs take more disk and can defer sync work. Rain keeps the existing default. Check the [operating guide](https://github.com/abradburne/rain/blob/main/OPERATIONS.md#sqlite-checkpoint-latency) before changing it.

In an earlier single-client diagnostic sweep, requests exceeding 10 ms recurred roughly every 60 inserts at 1,000 pages and every 230 at 4,000. This implicates automatic checkpointing in the periodic stalls. A separate process attempting passive checkpoints every 40 ms worsened contention in the local trial. Neither the trigger interval nor the observed worst request bounds future latency.

```sh
rain release
BENCH_CLIENTS=64 BENCH_SECONDS=30 BENCH_ROUTE='POST /messages' BENCH_CHECKPOINT_PAGES=8192 node bench/http.mjs
BENCH_CLIENTS=128 BENCH_SECONDS=15 BENCH_ROUTE='GET /rooms/1/messages' node bench/http.mjs
```

## Matched JSON API

Each fixture reads the first 100 rows in ID order or inserts one message and returns its ID and body. No authentication, search, jobs or live events here. Each GET returned 3,693 bytes. Each fixture passed row-count and integrity checks. See the [adapters, dependencies and commands](bench/matched/README.md) and [raw run data](bench/runs.json).

| Stack | WAL pages | GET/s | GET p99 ms | POST/s | POST p99 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| rain | 1000 | 27721 | 2.75 | 14592 | 21.61 |
| phoenix | 1000 | 7539 | 5.79 | 11189 | 7.48 |
| rails | 1000 | 3041 | 18.52 | 3610 | 15.08 |
| laravel | 1000 | 15365 | 4.21 | 15188 | 4.62 |
| rain | 8192 | 37142 | 1.72 | 40987 | 1.36 |
| phoenix | 8192 | 8368 | 4.82 | 16076 | 3.29 |
| rails | 8192 | 3659 | 9.9 | 4354 | 9.06 |
| laravel | 8192 | 15019 | 4.2 | 15206 | 4.22 |

One 12-second pass per operation at 32 clients per configuration. One connection per server, WAL with synchronous NORMAL. The default run used Rain, Phoenix, Rails, Laravel order. The 8,192-page run reversed it. Each run measured reads first, before writes. The read variation between passes therefore cannot be attributed to checkpointing. Small differences and absolute rankings need repeated runs on the intended hardware.

Rain uses its generated CRUD handlers, Phoenix uses Bandit and Exqlite, Rails uses a single Puma thread with ActionController::API and Laravel uses a persistent Swoole worker and Laravel router. Driver implementations, middleware and concurrency models differ. The first Rain binary used the previous generated entrypoint with the driver's default setting. The second verified its configured threshold at startup. A closed-loop client can hide delays during stalls, especially when the client itself is saturated.

## Original short runs

These are short local measurements of an authenticated Rain app. One release server, eight concurrent keep-alive clients sharing one account, one private conversation, no TLS, tracing off. Both client and database ran on the same Apple M4 Max as the server. Blood 0.0.22 and Node 24.20.0. Each database started fresh three times. Each route got 12 warmups and three seconds per run. Across all six runs, 333,283 measured responses passed with zero errors.

| Database | Request | Median req/s | Range req/s | p50 ms | p95 ms | p99 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| sqlite | GET /chat/1 | 5293 | 5292–5339 | 1.30 | 2.67 | 2.99 |
| sqlite | GET /rooms/1/messages | 9104 | 9094–9137 | 0.77 | 1.57 | 1.76 |
| sqlite | GET /attachments/1 | 9260 | 9170–9287 | 0.75 | 1.55 | 1.80 |
| sqlite | POST /messages | 1325 | 1321–1430 | 2.02 | 30.96 | 33.32 |
| postgres | GET /chat/1 | 2145 | 2143–2152 | 3.20 | 6.64 | 7.29 |
| postgres | GET /rooms/1/messages | 4680 | 4611–4933 | 1.47 | 3.03 | 3.43 |
| postgres | GET /attachments/1 | 3395 | 3354–3419 | 2.03 | 4.17 | 4.71 |
| postgres | POST /messages | 1715 | 1667–1751 | 4.13 | 8.63 | 9.75 |

Each percentile column is the median of three per-run percentiles. Timings include reading and checking the response in Node. Clients send the next request after the last finishes. This closed-loop setup can understate queuing delays during stalls. The ranges show run-to-run variation.

HTML renders the latest 100 messages. JSON returns 100 messages. The attachment is 64 KiB of database-backed bytes checked against the original. Writes use a CSRF token and verify the returned message ID. No connected WebSocket peers or background workers consume updates during the run. The numbers exclude password hashing at sign-in, remote storage, cross-host traffic and end-to-end notification delivery.

### Reproduce

Build from the Ember checkout with Rain on PATH. Use Node 24 for the HTTP client.

```sh
rain release
node bench/http.mjs
BENCH_CLIENTS=8 BENCH_SECONDS=10 BENCH_TRACE=1 node bench/http.mjs
```

For PostgreSQL use an isolated local test cluster. Supply PGUSER, PGPORT and PGPASSWORD in the environment with permission to create databases. The client uses createdb and dropdb on 127.0.0.1 with a random database name. Run `node bench/http.mjs --postgres`. The client ignores the app's configured database. If interrupted, check for a leftover ember_bench_ database in that test cluster.

Each run prints newline-delimited JSON with the binary SHA-256, environment summary and one result per route. A failed request or content check exits nonzero. Set BENCH_BINARY to select another release binary, BENCH_CLIENTS from 1 to 128 and BENCH_SECONDS from 1 to 180 per route.

Measured binary SHA-256 `7bac9f5933be2b95513000f75b36baf65ea57f9ca345771522c9fa9fd2902a12`.

## Reading a long conversation

Use the same client and a release binary for both sides of a comparison. Run from the Ember checkout. The fixture creates a private database, registers a reader, creates a direct room and sends one attachment plus 100 messages over HTTP. History mode then bulk loads another 40,000 messages in that room and 40,000 in someone else's closed room. `recent` places the visible block last. `dormant` puts all 40,000 inaccessible messages after it. These fixtures measure reads only. Bulk seeding skips job, notification, search and live delivery work.

```sh
BENCH_HISTORY=recent BENCH_CLIENTS=1 BENCH_SECONDS=3 BENCH_ROUTE='GET /rooms/1/messages' node bench/http.mjs
BENCH_HISTORY=dormant BENCH_CLIENTS=1 BENCH_SECONDS=3 BENCH_ROUTE='GET /rooms/1/messages' node bench/http.mjs
BENCH_HISTORY=recent BENCH_CLIENTS=8 BENCH_SECONDS=10 node bench/http.mjs
```

The first two commands time the newest 100 JSON messages. Omit BENCH_ROUTE in history mode to include full HTML, Inertia visits and HTML fragments. Select those individually with `GET /chat/1`, `GET /chat/1 [visit]` and `GET /rooms/1/messages [fragment]`. To compare short histories, omit BENCH_HISTORY and keep the same route. PostgreSQL runs use `--postgres` and analyze the messages table after seeding. History mode requires sqlite3 or psql on PATH, checks the cursor windows before timing and verifies every timed JSON row against the expected order, room and body.

Compare full and unchanged HTML payloads using the same history. The refresh run fetches a fresh digest, then checks that each response is 204 with an empty body. `mean_bytes` counts response bodies only. Both variants run authorization, SQL and template rendering. The digest costs CPU and can reduce throughput even as it saves transfer and DOM work.

```sh
BENCH_HISTORY=recent BENCH_ROUTE='GET /rooms/1/messages [fragment]' node bench/http.mjs
BENCH_HISTORY=recent BENCH_ROUTE='GET /rooms/1/messages [refresh]' node bench/http.mjs
```

## Reading during a SQLite write

```sh
BENCH_LOCK_MS=500 node bench/http.mjs
```

This single-request probe signs in, warms the HTML page and holds an independent SQLite writer reservation for up to the requested duration (1–2000 ms). Look for `before_release: true` and an elapsed time well below the deadline. Repeat the probe to distinguish lock waits from host scheduling delays. A session with no pending flash can render without taking the writer lock. A real flash message, a due session refresh or a trace write can still require it. This probe requires sqlite3 and runs with tracing disabled.
