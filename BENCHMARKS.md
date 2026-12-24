# Dynamic HTTP in Ember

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

## Reproduce

Build from the Ember checkout with Rain on PATH. Use Node 24 for the HTTP client.

```sh
rain release
node bench/http.mjs
BENCH_CLIENTS=8 BENCH_SECONDS=10 BENCH_TRACE=1 node bench/http.mjs
```

For PostgreSQL use an isolated local test cluster. Supply PGUSER, PGPORT and PGPASSWORD in the environment with permission to create databases. The client uses createdb and dropdb on 127.0.0.1 with a random database name. Run `node bench/http.mjs --postgres`. The client ignores the app's configured database. If interrupted, check for a leftover ember_bench_ database in that test cluster.

Each run prints newline-delimited JSON with the binary SHA-256, environment summary and one result per route. A failed request or content check exits nonzero. Set BENCH_BINARY to select another release binary, BENCH_CLIENTS from 1 to 64 and BENCH_SECONDS from 1 to 60 per route.

Measured binary SHA-256 `7bac9f5933be2b95513000f75b36baf65ea57f9ca345771522c9fa9fd2902a12`.
