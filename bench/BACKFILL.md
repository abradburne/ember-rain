# Moving SQLite backfill out of the request handler

This experiment builds on the [histogram and WAL restart patch](SQLITE.md). The comparison starts with that patched build, including the same Ember query. The candidate changes how frequently SQLite copies WAL pages to the main file and who does that work. These measurements combine both changes.

**Durability policy** — Both builds use WAL and synchronous NORMAL. The committing request waits for a stable WAL sync at the 1,000-frame threshold. The candidate remembers the last synced frame within the same generation and continues to sync after each further 1,000 frames, or earlier at handoff. A single transaction can cross a threshold. The candidate targets 4,000 frames for backfill. Simply raising `wal_autocheckpoint` to 4,000 would extend the unsynced interval. This build keeps it at 1,000.

NORMAL can lose recent unsynced transactions on power failure. Neither build guarantees power-loss durability of every acknowledged write. FULL, explicit checkpoint requests, memory databases and exclusive writers retain their existing paths. The patched Ember entrypoint runs the worker only for SQLite `serve` with a multithreaded task pool. An explicit `RAIN_SQLITE_CHECKPOINT_PAGES` sets both targets to the configured value. Leave it unset to reproduce the experiment.

**Contention** — The pool moves the sole writer connection to a worker through a one-slot channel. The worker tries WRITE without waiting, verifies the same WAL publication, then attempts a passive backfill and restart. Later requests may wait for the writer. The next generation still drains the old file before reuse. A worker handoff on every 1,000-frame sync alone moved the stall to the following request in preliminary testing. Batching multiple synced intervals amortizes that work.

**Space** — At 4 KiB per page, a full 4,000-frame log is about 16 MiB versus 4 MiB before. This target does not cap file size. Pinned reads and other writers can delay recycling. A larger log can increase recovery time.

## Sustained signed-in writes

Apple M4 Max, Node 24.20.0, Blood 0.0.22, loopback and fresh databases on the Data volume. One server and one private conversation per trial. No tracing, chat workers or connected peers. Run order at each concurrency was baseline, candidate, candidate, baseline. Results average the two per-run measurements for each build, except the worst column which reports the maximum. Percentiles include client time.

| Clients | Build | Writes/s | p50 ms | p95 ms | p99 ms | Worst ms | Largest exit WAL MiB |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | Baseline | 1464 | 0.27 | 0.55 | 11.04 | 164.24 | 0.50 |
| 1 | Worker | 1843 | 0.26 | 0.54 | 11.41 | 36.54 | 7.92 |
| 32 | Baseline | 1477 | 26.14 | 41.69 | 52.75 | 108.45 | 2.24 |
| 32 | Worker | 2392 | 11.54 | 31.73 | 40.83 | 89.12 | 14.12 |
| 128 | Baseline | 1562 | 80.41 | 120.78 | 127.31 | 175.48 | 1.22 |
| 128 | Worker | 2547 | 50.14 | 72.47 | 88.57 | 117.86 | 13.10 |

All 677,649 timed writes passed. All 12 process recovery checks passed, covering 679,005 messages including fixtures and warmup. [Raw measurements](backfill-runs.jsonl) contain one configuration, measurement and recovery record per run. The first binary hash is the baseline.

At 32 clients throughput rose 62% and p99 fell 23%. At 128 clients throughput rose 63% and p99 fell 30%. The single-client p99 rose slightly. The results reflect this machine and workload, and individual requests can still stall.

## Recovery checks

The client waits for all responses, kills its disposable server with SIGKILL, runs SQLite integrity and foreign-key checks, verifies the message count including 101 fixture and 12 warmup rows, then runs Ember status on the recovered database. This checks process death with the OS still running. The sample at exit can miss the peak WAL size.

The Blood simulator separately discards volatile writes and checks recovery between syncs, with a pending handoff and after restart. Other tests exercise an intervening writer, a pinned reader, FULL policy, shutdown with queued work and returning the writer to ordinary service.

## Reproduce

Use this benchmark commit, a sibling Blood checkout, Blood 0.0.22, Node 24 and the SQLite CLI. Run from Ember. The two patches apply only inside the temporary workspace. Normal Rain builds still use the registered Blood packages. Use only trusted local sources.

```sh
set -eu
work=$(mktemp -d)
mkdir "$work/Ember"
git -C ../Blood archive 0d07ddcf89721ce27cff19f8a346029fc0f28937 pkg | tar -xf - -C "$work"
git archive 7ea10ed | tar -xf - -C "$work/Ember"
printf '%s\n' 'Workspace { members: ["Ember","pkg/**"] }' > "$work/workspace.blood"
sed -e 's/, source: .Blood//g' -e '/    grants:/,$d' package.blood > "$work/Ember/package.blood"
echo '}' >> "$work/Ember/package.blood"
(cd "$work" && git apply -) < bench/bsqlite.patch
(cd "$work/Ember" && blood pkg lock --offline && blood build app.main -o ../baseline)
(cd "$work" && git apply -) < bench/backfill.patch
(cd "$work/Ember" && blood test . && blood build app.main -o ../candidate)
export BENCH_ROUTE='POST /messages'
for clients in 1 32 128; do
  for build in baseline candidate candidate baseline; do
    BENCH_CLIENTS=$clients BENCH_SECONDS=30 BENCH_BINARY="$work/$build" node bench/http.mjs --recover
  done
done
```

For comparable disk timings, set `TMPDIR` to a directory on the volume under test before running these commands. The benchmark kills only its own child process.
