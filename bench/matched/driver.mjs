import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { Agent, request } from 'node:http'
import { createServer } from 'node:net'
import assert from 'node:assert/strict'

const clients = Number(process.env.BENCH_CLIENTS || 32)
const seconds = Number(process.env.BENCH_SECONDS || 15)
assert(Number.isInteger(clients) && clients > 0 && clients <= 128)
assert(Number.isInteger(seconds) && seconds > 0 && seconds <= 180)
const pages = Number(process.env.BENCH_CHECKPOINT_PAGES || 1000)
assert([1000, 8192].includes(pages))
const port = 3000,
  host = '127.0.0.1'
const probe = createServer().listen(port, host)
await once(probe, 'listening')
await new Promise((done) => probe.close(done))
const body = 'Benchmark message'
const payload = Buffer.from(JSON.stringify({ body }))
const commands = {
  rain: [resolve('rain-http'), 'serve'],
  phoenix: ['mix', 'run', 'server.exs'],
  rails: ['puma', '-e', 'production', '-t', '1:1', '-b', 'tcp://127.0.0.1:3000', 'rails.ru'],
  laravel: [process.env.PHP_BINARY || 'php', 'laravel/server.php'],
}
const selected = process.argv.slice(2)
for (const name of selected.length ? selected : Object.keys(commands)) {
  assert(Object.hasOwn(commands, name))
  const dir = mkdtempSync(join(tmpdir(), 'rain-match-'))
  const db = join(dir, 'test.db')
  const env = { ...process.env, RAIN_DB: db, BENCH_DB: db, MIX_ENV: 'prod', RAILS_ENV: 'production' }
  delete env.RAIN_DATABASE_URL
  delete env.RAIN_ENV
  env.RAIN_SQLITE_CHECKPOINT_PAGES = String(pages)
  const sql = (query) => execFileSync('sqlite3', [db, query], { encoding: 'utf8' }).trim()
  const agent = new Agent({ keepAlive: true, maxSockets: clients })
  let child
  const ids = new Set()
  function call(write = false) {
    return new Promise((ok, fail) => {
      const req = request(
        {
          host,
          port,
          agent,
          path: '/messages',
          method: write ? 'POST' : 'GET',
          headers: write ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {},
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => (text += chunk))
          res.on('error', fail)
          res.on('end', () => {
            try {
              assert.equal(res.statusCode, write ? 201 : 200, text.slice(0, 90))
              assert.match(res.headers['content-type'], /application\/json/)
              const data = JSON.parse(text)
              if (write) {
                assert(
                  Number.isSafeInteger(data.id) &&
                    data.id > 100 &&
                    !ids.has(data.id) &&
                    data.body === body,
                )
                ids.add(data.id)
              } else {
                assert(data.length === 100 && data.every((r, i) => r.id === i + 1 && r.body === body))
              }
              ok(text.length)
            } catch (e) {
              fail(e)
            }
          })
        },
      )
      req.on('error', fail)
      req.setTimeout(15000, () => req.destroy(Error('response timeout')))
      req.end(write ? payload : null)
    })
  }
  try {
    execFileSync(commands.rain[0], ['migrate'], { cwd: dir, env })
    sql(
      "WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<100) INSERT INTO messages(body) SELECT 'Benchmark message' FROM n",
    )
    const [bin, ...args] = commands[name]
    child = spawn(bin, args, {
      cwd: name === 'phoenix' ? 'phoenix' : name === 'rain' ? dir : '.',
      env,
      stdio: ['ignore', 'ignore', 'inherit'],
    })
    for (let i = 0; ; i++) {
      assert.equal(child.exitCode, null, name + ' exited')
      try {
        await call()
        break
      } catch (err) {
        if (i > 150 || err.code !== 'ECONNREFUSED') throw err
        await wait(80)
      }
    }
    for (const write of [false, true]) {
      for (let i = 0; i < 50; i++) await call(write)
      const t = [],
        start = performance.now()
      let bytes = 0
      await Promise.all(
        Array.from({ length: clients }, async () => {
          while (performance.now() < start + seconds * 1000) {
            const before = performance.now()
            const size = await call(write)
            bytes += size
            t.push(performance.now() - before)
          }
        }),
      )
      const elapsed = performance.now() - start
      t.sort((a, b) => a - b)
      const p = (q) => +t[Math.ceil(q * t.length) - 1].toFixed(2)
      console.log(
        JSON.stringify({
          name,
          pages,
          method: write ? 'POST' : 'GET',
          clients,
          seconds,
          count: t.length,
          rps: Math.round((t.length * 1000) / elapsed),
          p50: p(0.5),
          p95: p(0.95),
          p99: p(0.99),
          bytes: Math.round(bytes / t.length),
        }),
      )
    }
    assert.equal(+sql('SELECT COUNT(*) FROM messages'), 100 + ids.size)
    assert.equal(sql('PRAGMA integrity_check'), 'ok')
    console.log(JSON.stringify({ name, verified: ids.size }))
  } finally {
    agent.destroy()
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    rmSync(dir, { recursive: true, force: true })
  }
}
