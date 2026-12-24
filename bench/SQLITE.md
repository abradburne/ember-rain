# SQLite writes and room history

Ember now reads the latest 100 messages in SQLite with one ordered scan. Two unique lookups supply author and attachment size. The membership check stays inside the statement. PostgreSQL keeps its indexed join. Anchored pages keep the bounded subquery. The regular build includes this query change.

The write results require the [local Blood patch](bsqlite.patch). The patch is an experiment against the pinned engine, separate from the default build. Both binaries use WAL, synchronous NORMAL and a 1,000-page automatic checkpoint. NORMAL can lose recent writes on power loss.

## Signed-in HTTP results

Apple M4 Max, Node 24.20.0, Blood 0.0.22, loopback, SQLite on the Data volume. One server, a fresh database per run, tracing disabled. We built the baseline from Ember ad6c25b. The candidate includes both changes. Each short-room figure is the median of three four-second runs. Each long layout ran once per build for four seconds. Reads used 16 clients. Writes ran twice per build at each concurrency for 12 seconds in baseline, candidate, candidate, baseline order. The table averages each pair of write measurements. Worst is the maximum observed. Percentiles summarize per-run measurements and include client time.

| Operation | Build | Requests/s | p50 ms | p95 ms | p99 ms | Worst ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| GET short | Baseline | 7795 | 1.94 | 3.82 | 3.93 | 7.49 |
| GET short | Candidate | 10309 | 1.47 | 2.86 | 3.03 | 5.13 |
| GET recent | Baseline | 6822 | 2.21 | 4.37 | 4.50 | 6.87 |
| GET recent | Candidate | 7828 | 1.93 | 3.81 | 3.91 | 5.54 |
| GET dormant | Baseline | 583 | 25.68 | 51.11 | 51.98 | 52.99 |
| GET dormant | Candidate | 775 | 19.36 | 38.46 | 39.18 | 40.81 |
| POST × 1 | Baseline | 1406 | 0.29 | 0.43 | 15.71 | 31.35 |
| POST × 1 | Candidate | 1420 | 0.26 | 0.41 | 12.52 | 34.23 |
| POST × 32 | Baseline | 1353 | 32.23 | 41.66 | 57.59 | 109.01 |
| POST × 32 | Candidate | 1394 | 26.20 | 42.88 | 52.38 | 114.51 |
| POST × 128 | Baseline | 1484 | 82.95 | 112.72 | 118.19 | 137.23 |
| POST × 128 | Candidate | 1459 | 81.55 | 116.56 | 137.05 | 181.84 |

All 486,382 measured requests in this series passed. [Raw results](sqlite-runs.jsonl) pair each run configuration with its response metrics. The first SHA-256 identifies the baseline. The short-room median improved by 32%. Writes showed smaller gains at one and 32 clients, with lower p99 but higher worst cases. At 128 clients the candidate lost throughput and p99 rose by 16%.

### Longer 128-client check

We repeated the same write workload for 30 seconds per run, candidate first and last. All 182,835 additional requests passed. Average throughput rose from 1,465 to 1,572 requests/s. Mean run p99 moved from 135.38 to 132.25 ms, while the worst request rose from 187.42 to 196.05 ms. The two series disagree on the direction of the 128-client change. Treat that result as inconclusive. This remains a single SQLite writer with queued requests.

## Where the time went

A warmed in-memory transaction inserted eight distinct flash tokens, each with one tracked integer expiry. On insert five the old engine ran out of inline entries and cloned 45 histograms. The development builds measured 1,482,019 allocated bytes and 47 buffer copies on that insert before the patch, and 3,195 bytes and two copies after it. The counters cover one insert, including its SQL execution. They measure allocation traffic, not retained memory.

The first four changes still fit inline. On overflow Blood keeps changed bucket counts per column. More than 32 distinct buckets in one column promotes that column alone to a full private histogram. Commit merges changes, rollback discards them, and schema changes fold the pending counts into the new catalog.

Timing probes showed that the WAL sync, main file sync and reset dominated the periodic stalls. A completed automatic backfill now reuses the main file sync only while the checkpoint and reader-zero locks remain held. Shared NORMAL writers can restart the logical log and defer physical truncation and its sync to the next generation, before writing the header. This can spread the pause over consecutive writes. Old WAL bytes can remain on disk until then. Explicit TRUNCATE still requests immediate reclamation.

The two-listener SQLite retry test passed with 128 clients for both database and cookie sessions. Each same-key race produced one creation and 127 replays. Split-room races returned 64 conflicts and revoked access returned 403. A separate HTML read finished in 0.57 ms while another process held a 500 ms write reservation.
## Reproduce the SQLite experiment

The regular Ember build uses the Blood revision in package.lock. The [engine patch](bsqlite.patch) applies to Blood 0d07ddcf89721ce27cff19f8a346029fc0f28937. It changes Blood's own SQLite implementation. Neither the system SQLite library nor the compiler needs rebuilding. Keep the patched build separate from normal releases.

Run from Ember with Blood 0.0.22, Node 24, the SQLite CLI and a sibling Blood checkout. Use a fresh scratch directory on the volume being measured. The local workspace resolves all packages from the same Blood tree. Only use this with trusted sources.

```sh
set -eu
work=$(mktemp -d)
mkdir "$work/Ember"
git -C ../Blood archive 0d07ddcf89721ce27cff19f8a346029fc0f28937 pkg | tar -xf - -C "$work"
git archive ad6c25b | tar -xf - -C "$work/Ember"
printf '%s\n' 'Workspace { members: ["Ember","pkg/**"] }' > "$work/workspace.blood"
sed -e 's/, source: .Blood//g' -e '/    grants:/,$d' package.blood > "$work/Ember/package.blood"
echo '}' >> "$work/Ember/package.blood"
(cd "$work/Ember" && blood pkg lock --offline && blood build app.main -o ../base)
(cd "$work" && git apply --check -) < bench/bsqlite.patch
(cd "$work" && git apply -) < bench/bsqlite.patch
cp content.blood content_tests.blood "$work/Ember/"
(cd "$work/Ember" && blood build app.main -o ../patched)
for build in base patched; do
  export BENCH_BINARY="$work/$build"
  BENCH_CLIENTS=16 BENCH_SECONDS=4 BENCH_ROUTE='GET /rooms/1/messages' node bench/http.mjs
  for clients in 1 32 128; do
    BENCH_CLIENTS=$clients BENCH_SECONDS=12 BENCH_ROUTE='POST /messages' node bench/http.mjs
  done
done
```

Use `BENCH_HISTORY=recent` or `BENCH_HISTORY=dormant` for the long reads. The harness seeds 40,000 visible and 40,000 private messages, checks denied reads and cursors, then verifies every returned message. For the two-process retry cases run `bench/write-retries.mjs` with 128 clients, with and without `--cookie`.
