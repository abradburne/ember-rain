# Message retries under contention

[Rain b4cc176](https://github.com/abradburne/rain/commit/b4cc17680872eee6b7bb936782118f0131b12f51) and [Ember 826ea5c](https://github.com/abradburne/ember-rain/commit/826ea5c8dd08f2ddc97751eafc9b05bf9f6b108b), 24 December 2026 UTC. Apple M4 Max, Blood 0.0.22, Node 24.20.0. The HTTP tests used two local server processes sharing a disposable SQLite or PostgreSQL 19.0 database, with tracing enabled.

## 128 concurrent submissions

For each database we tested both database sessions and encrypted cookies. All four combinations passed [the retry test](write-retries.mjs).

| Race per configuration | Result |
| --- | --- |
| Same key, actor, room and body | 1 creation and 127 replays with identical response bodies. One message, alert, search entry, receipt and chat job. |
| One key split evenly between two rooms | 1 creation, 63 replays and 64 expected HTTP 409 conflicts. |
| Private membership removed before retry | HTTP 403 without the original message. |
| Session revoked during a retry under a write lock | HTTP 403 without the original message. |

The test also checked that another account could reuse the same key independently. Sampled `rain explain` output omitted the key, CSRF token and body. A replay created no additional job or live update.

Run from the Ember root with Node 24 and the SQLite CLI. For PostgreSQL, provide the client utilities and set `PGUSER`, `PGPASSWORD` and `PGPORT` for a disposable loopback cluster with database creation privileges.

```sh
rain build
export BENCH_CLIENTS=128
node bench/write-retries.mjs
node bench/write-retries.mjs --cookie
node bench/write-retries.mjs --postgres
node bench/write-retries.mjs --postgres --cookie
```

## Paced retries with a chat worker

A separate soak ran a live `chat` worker and targeted one burst every 300 ms. Bursts never overlapped. Each burst sent 32 concurrent requests in four groups of eight. Each group shared a key. One group split its requests evenly between two rooms. Every 100 bursts the test forced one receipt to expire and raced its replacement against maintenance. This simulated expiry without waiting 24 hours.

| Database | Sessions | Candidate requests in 210 s | Candidate p99 ms | Release requests in 75 s | Release p99 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| SQLite | Database | 22,304 | 243.4 | 7,968 | 175 |
| SQLite | Encrypted cookie | 22,240 | 243.5 | 7,968 | 260.8 |
| PostgreSQL | Database | 22,304 | 73.5 | 7,968 | 35.4 |
| PostgreSQL | Encrypted cookie | 22,336 | 35.4 | 7,968 | 35.5 |

Each duration is a target. The longer trials used a candidate build before the final browser notice and route generation changes. The shorter trials ran 31,872 requests on the linked revisions, with 3,984 creations, 23,904 replays and 3,984 expected conflicts.

Across both builds, **121,056 submissions** produced 15,132 creations, 90,792 replays and 15,132 expected 409 responses. All 32 forced renewals succeeded. No unexpected responses occurred. Message, alert, search, live sequence and completed chat job counts matched creations. Receipt counts accounted for forced renewals.

Latency covers the loopback request through the final response byte with tracing on. Host load varied and pacing capped demand, so these figures cannot establish peak throughput.

## Cost of ordinary unkeyed writes

A warmed SQLite probe ran inside one candidate binary with only the schema varying. We sampled `std.perf.heap_bytes` and `std.perf.buffer_copies` across 100 unkeyed posts with 4,000-byte bodies. Mean allocation traffic rose from 1,915,951 bytes per request on runtime schema 3 to 1,981,503 on schema 4. A 16-byte body showed the same **65,552 extra bytes and two buffer copies**. Adding just the receipt table reproduced the increase. Removing its expiry index had no effect.

Blood’s SQLite engine buffers up to four pending histogram changes per transaction. On overflow, `materialize_class_deltas` copies every ready histogram, including two 32,776-byte buffers for the receipt table. In Ember the cost appeared during the room update. A separate probe inserted eight `rain_flash` rows in one warmed transaction, each with one tracked integer. Only insert five changed, from 1,416,219 to 1,481,771 allocated bytes. The extra allocation tracks the schema, independently of retry callbacks. These counters measure cumulative allocations. Retained memory and throughput require separate measurements.
