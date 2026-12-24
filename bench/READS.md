# Ember read and rendering results

Rain CLI versions 0.0.1. Ember 5177a2b and 28ec94f were built from byte-identical copies of all tracked files at those revisions. The newer revision includes the bounded message query, migration 15, compiled view changes, SQLite flash read and scoped names. The tables below measure those revisions specifically. Later work added conditional fragment refresh and initial page reuse.

## History and short rooms

Apple M4 Max, Node 24.20.0, loopback, SQLite on the Data volume and PostgreSQL 19.0 on loopback. Tracing was off. Each paired run signed in and warmed the chosen endpoint. The SQLite runs used 16 clients and four seconds per endpoint, the PostgreSQL runs four clients and two seconds. Medians of three per-run measurements, with the run order reversed in the middle pair. No request or content errors. The host was shared. These are directional samples, not production capacities. Compare within each row.

| Engine and workload | p50 ms before | p50 ms after | p95 ms before | p95 ms after | req/s before | req/s after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SQLite recent JSON | 248.41 | 2.17 | 492.30 | 4.44 | 59 | 6715 |
| SQLite dormant JSON | 252.99 | 27.46 | 494.11 | 54.78 | 57 | 500 |
| SQLite short JSON | 1.69 | 1.91 | 4.27 | 6.26 | 7516 | 6058 |
| SQLite short HTML | 2.84 | 2.88 | 5.89 | 5.70 | 4772 | 5167 |
| PostgreSQL recent JSON | 0.57 | 0.69 | 1.15 | 1.42 | 5347 | 4342 |
| PostgreSQL dormant JSON | 5.13 | 0.70 | 10.40 | 1.43 | 591 | 4373 |

Each long layout has 40,000 visible messages and 40,000 unrelated private messages plus 101 ordinary fixture rows. Recent puts the visible block last. Dormant puts the unrelated private block last. The short room has 101 rows. The history benchmark checks private-room denial, four cursor cases, and every returned JSON row. PostgreSQL seeds are followed by ANALYZE messages.

The large SQLite win comes with a measurable tradeoff on short rooms. A bounded ordered query, including the authorization test and a final order after enrichment, avoids joining and sorting the whole room. Blood's SQLite engine may still walk newer unrelated rows in reverse ID order to find enough visible messages. Materialized room activity is updated asynchronously and cannot safely supply an upper bound. PostgreSQL can use the composite index directly.

Use the client in Ember 07d166c or newer with BENCH_BINARY pointing to each executable. Exact commands for one sample follow.

```sh
export BENCH_CLIENTS=16 BENCH_SECONDS=4
BENCH_HISTORY=recent BENCH_ROUTE='GET /rooms/1/messages' node bench/http.mjs
BENCH_HISTORY=dormant BENCH_ROUTE='GET /rooms/1/messages' node bench/http.mjs
BENCH_ROUTE='GET /rooms/1/messages' node bench/http.mjs
BENCH_ROUTE='GET /chat/1' node bench/http.mjs

export BENCH_CLIENTS=4 BENCH_SECONDS=2
BENCH_HISTORY=recent BENCH_ROUTE='GET /rooms/1/messages' node bench/http.mjs --postgres
BENCH_HISTORY=dormant BENCH_ROUTE='GET /rooms/1/messages' node bench/http.mjs --postgres
```

Executable SHA-256 digests

- 5177a2b  `4457362ceea7abf4270dbfa42cd0ea428ee66cda3b302a69ddeac500f17e1af4`
- 28ec94f  `4f0ad9b31230fddbfc10255e88a6a1f2142aeb8abb6a926e1e1e70340608a210`

## Writer reservation

On a separate set of earlier paired binaries, a 500 ms independent SQLite writer reservation produced median 506.40 ms before the flash preflight and 0.49 ms after it. Three fresh sessions per binary. The probe signs in, warms the page and intentionally has no pending flash or trace write. An actual flash must still be consumed atomically.

```sh
BENCH_LOCK_MS=500 node bench/http.mjs
```

## Browser and transfer

The conditional refresh benchmark measured HTML responses with 17,700 body bytes and equivalent unchanged responses with zero body bytes on SQLite and PostgreSQL. HTTP headers still travel. Both versions authorize and render on every request. The new code adds a SHA-256 calculation.

```sh
BENCH_CLIENTS=2 BENCH_SECONDS=2 BENCH_HISTORY=recent BENCH_ROUTE='GET /rooms/1/messages [fragment]' node bench/http.mjs
BENCH_CLIENTS=2 BENCH_SECONDS=2 BENCH_HISTORY=recent BENCH_ROUTE='GET /rooms/1/messages [refresh]' node bench/http.mjs
```

With initial feed reuse, the short room avoided transferring the same 17,394-byte fragment again. The four-response startup fixture (document, directory, roster and first feed validation) moved from 74,610 to 57,972 body bytes in the development snapshots. The HTML-only cost was around 3% lower throughput in three paired 8-client, 3-second tests (5,191 to 5,044 req/s, p50 1.34 to 1.39 ms).

Headless Chrome covered database and encrypted session cookies, three isolated users, navigation, history, pagination, delayed refresh after clearing the target, DOM identity preservation, member removal while connected, and native form flash consumption. A production proxy-mode loopback test also confirmed both session providers reject a copied cookie after sign-out, and that headers, message body and fragment digest did not enter the request journal. It simulated the local proxy's Host and Origin forwarding and did not terminate TLS.

## PostgreSQL follow-up

In a separate comparison with Ember 07d166c, PostgreSQL chose the primary key for recent rooms and migration 15’s composite index for dormant rooms in the direct ordered join on the latest page. SQLite retained the bounded subquery. Three paired samples with four clients and two seconds per sample on the same 80k layout measured 3,940 to 4,973 requests/s for recent rooms and 4,081 to 4,493 for dormant rooms. Recent p95 fell from 1.63 to 1.22 ms. Dormant p95 was similar at 1.56 and 1.57 ms.

At Ember aeeb5da, a separate SQLite pass with 64 concurrent clients ran for 15 seconds per route, with 317,365 successful requests and zero errors. Recent rooms reached 6,715 requests/s (p95 9.70 ms), dormant rooms 567 (115.26 ms), short rooms 7,888 (8.44 ms), and unchanged HTML refreshes 5,973 (11.71 ms). The dormant case still needs work.
