# Matched SQLite HTTP benchmark

These local-only fixtures compare a narrow JSON API. Never expose the generated CRUD server or the benchmark adapters to a network. Run from this directory with a free loopback port 3000, a recent Rain CLI, Blood 0.0.22, Node 24 and sqlite3. Use a volume with enough space for the build and databases. Set TMPDIR to an absolute path to place databases on a specific volume.

## Generate Rain

```sh
rain new fixture
(cd fixture && rain generate model Message body:string && blood pkg lock && blood build -o ../rain-http)
```

Every fixture uses that binary to migrate a separate temporary database. Rebuild the fixture after changing the Rain entrypoint.

## Set up the other adapters

- Rails 8.1.4.1 on Ruby 3.4.10 with Puma 8.0.2 and sqlite3 2.10.2. Install those gems in an isolated Ruby environment. The harness runs Puma with one thread in production mode.
- Phoenix 1.8.18 on Elixir 1.19.6 and OTP 28. Run `(cd phoenix && MIX_ENV=prod mix deps.get && MIX_ENV=prod mix deps.compile)`. The lock pins Bandit and Exqlite.
- Laravel 12.78 on PHP 8.4.23 with SQLite3 and Swoole 6.2.0. Set PHP_BINARY to the absolute CLI path if php is outside PATH. Run `composer install -d laravel --no-plugins --no-scripts`. This fixture boots a persistent Laravel application and dispatches through its router with one Swoole worker. It omits the HTTP kernel middleware and Octane.

## Run

```sh
BENCH_SECONDS=12 node driver.mjs rain phoenix rails laravel
BENCH_SECONDS=12 BENCH_CHECKPOINT_PAGES=8192 node driver.mjs laravel rails phoenix rain
```

You can pass any subset of the four names. The driver uses 32 keep-alive clients by default. Set BENCH_CLIENTS from 1 to 128 and BENCH_SECONDS from 1 to 180. The two supported checkpoint settings are 1000 and 8192. Keep the same disk and settings for every adapter. Repeat in alternating order before using small differences to make decisions.

The driver checks all 100 IDs and bodies on every GET and verifies unique IDs and echoed content on POST. It checks the final row count including 50 warmup inserts and runs SQLite integrity_check. A failed check stops the run. Count a result only when its final verified record appears. Times include client-side parsing and validation. A single Node client process can cap peak throughput.

Each server runs alone with one SQLite connection, WAL and synchronous NORMAL. Rain uses its generated model API with Blood's SQLite implementation. Phoenix uses a router, controller and Exqlite. Rails uses ActionController::API and the sqlite3 gem. Laravel uses SQLite3 directly. The clients submit the same JSON and the database schema is identical. Laravel returns the last insert ID and supplied body. The others use INSERT RETURNING. The stacks differ in dispatch, scheduling, SQL drivers, prepared statement caching and validation. These measurements do not predict the performance of a full application on any of these frameworks.
