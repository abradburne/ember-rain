import { spawn, execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { Agent, request } from 'node:http'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { cpus, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

// Client-side benchmark only. Never reuse the application's environment or database.
const binary = resolve(process.env.BENCH_BINARY || './rain-app')
const hash = createHash('sha256').update(readFileSync(binary)).digest('hex')
const clients = Number(process.env.BENCH_CLIENTS || 8)
const seconds = Number(process.env.BENCH_SECONDS || 3)
const tracing = process.env.BENCH_TRACE === '1'
const postgres = process.argv.includes('--postgres')
assert(Number.isInteger(clients) && clients >= 1 && clients <= 128)
assert(Number.isInteger(seconds) && seconds >= 1 && seconds <= 180)
const only = process.env.BENCH_ROUTE
const pages = process.env.BENCH_CHECKPOINT_PAGES
if (only) assert(['GET /chat/1','GET /rooms/1/messages','GET /attachments/1','POST /messages'].includes(only))
if (pages) assert(!postgres && /^[1-9][0-9]*$/.test(pages) && Number(pages)<=65536)
const scratch = mkdtempSync(join(tmpdir(), 'ember-http-'))
const db = 'ember_bench_' + randomUUID().replaceAll('-', '')
const agent = new Agent({ keepAlive: true, maxSockets: clients })
const loopback = '127.0.0.1'
let server, created = false, port
let cookie = '', csrf = ''
const { PATH, PGUSER, PGPORT, PGPASSWORD } = process.env
const pg = { PATH, PGUSER, PGPORT, PGPASSWORD, PGHOST: loopback, PGDATABASE: 'postgres' }
const env = { PATH: process.env.PATH, HOME: scratch, RAIN_TRACE: tracing ? '1' : '0' }
if (pages) env.RAIN_SQLITE_CHECKPOINT_PAGES = pages
const run = (...args) => JSON.parse(execFileSync(binary, args, { env, cwd: scratch, encoding: 'utf8' }))

function call(path, body, status = 200, filename = '') {
  const headers = { Origin: 'http://' + loopback + ':' + port, Cookie: cookie }
  const payload = filename ? body : body ? Buffer.from(JSON.stringify(body)) : null
  if (payload) {
    headers['X-CSRF-Token'] = csrf
    headers['Content-Type'] = filename ? 'application/octet-stream' : 'application/json'
    headers['Content-Length'] = payload.length
    if (filename) headers['X-Rain-Filename'] = filename
  }
  return new Promise((ok, fail) => {
    const req = request({ host: loopback, port, path, headers, agent,
      method: payload ? 'POST' : 'GET', signal: AbortSignal.timeout(15000) }, res => {
      const chunks = []
      res.on('error', fail)
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => {
        if (res.statusCode !== status) return fail(Error(path + ' returned ' + res.statusCode))
        const next = res.headers['set-cookie']?.[0]
        if (next) cookie = next.split(';')[0]
        ok(Buffer.concat(chunks))
      })
    })
    req.on('error', fail)
    req.end(payload)
  })
}

async function measure(route, send, check) {
  if (only && route !== only) return
  for (let i = 0; i < 12; i++) check(await send())
  const times = []
  const stalls = []
  let bytes = 0, errors = 0, firstError
  const start = performance.now()
  const until = start + seconds * 1000
  async function client() {
    while (performance.now() < until) {
      const t = performance.now()
      try {
        const body = await send()
        check(body)
        bytes += body.length
        const latency = performance.now() - t
        times.push(latency)
        if (clients === 1 && latency >= 10 && stalls.length < 16) stalls.push(times.length)
      } catch (err) {
        errors++
        firstError ??= err
        break
      }
    }
  }
  await Promise.all(Array.from({ length: clients }, client))
  const elapsed = performance.now() - start
  times.sort((a, b) => a - b)
  const pct = n => times.length ? Number(times[Math.ceil(times.length * n) - 1].toFixed(2)) : null
  console.log(JSON.stringify({ route, completed: times.length, errors,
    rps: Math.round(times.length * 1000 / elapsed), p50_ms: pct(.50), p95_ms: pct(.95),
    p99_ms: pct(.99), max_ms: pct(1), first_over_10ms: clients === 1 ? stalls : undefined, mean_bytes: Math.round(bytes / times.length) }))
  if (firstError) throw firstError
}

try {
  const probe = createServer().listen(0, loopback)
  await once(probe, 'listening')
  port = probe.address().port
  await new Promise(done => probe.close(done))
  env.RAIN_PORT = String(port)
  if (postgres) {
    assert(/^[A-Za-z_][A-Za-z_0-9]*$/.test(pg.PGUSER || ''))
    assert(/^[0-9]+$/.test(pg.PGPORT || '') && pg.PGPASSWORD)
    execFileSync('createdb', ['-h',loopback,'-p',pg.PGPORT,'-U',pg.PGUSER,db], { env: pg })
    created = true
    env.RAIN_DATABASE_URL = 'postgres://' + pg.PGUSER + ':' + encodeURIComponent(pg.PGPASSWORD) +
      '@' + loopback + ':' + pg.PGPORT + '/' + db + '?sslmode=disable'
  } else env.RAIN_DB = join(scratch, 'bench.db')
  assert(run('migrate').runtime.ready)
  server = spawn(binary, ['serve'], { env, cwd: scratch, stdio: 'ignore' })
  for (let i = 0; ; i++) {
    assert.equal(server.exitCode, null)
    try { await call('/_rain/ready'); break } catch (err) {
      if (i === 100) throw err
      await wait(50)
    }
  }
  csrf = JSON.parse(await call('/auth/csrf')).token
  await call('/auth/register', {name: 'Reader', password: randomUUID()})
  csrf = JSON.parse(await call('/auth/csrf')).token
  await call('/directs', {user_ids: []})
  const message = () => call('/messages', {room_id: 1, body: 'Benchmark message'}, 201)
  const original = Buffer.alloc(65536, 69)
  const file = JSON.parse(await call('/rooms/1/attachments', original, 201, 'fixture.txt'))
  for (let i = 0; i < 100; i++) await message()
  console.log(JSON.stringify({ database: postgres ? 'postgres' : 'sqlite', clients, seconds,
    tracing, checkpoint_pages: pages ? Number(pages) : undefined, cpu: cpus()[0].model, node: process.version, sha256: hash }))
  await measure('GET /chat/1', () => call('/chat/1'), body => {
    assert(body.includes('<html') && body.includes('Benchmark message'))
  })
  await measure('GET /rooms/1/messages', () => call('/rooms/1/messages'), body => {
    assert.equal(JSON.parse(body).length, 100)
  })
  await measure('GET /attachments/1', () => call('/attachments/' + file.id), body => {
    assert(body.equals(original))
  })
  await measure('POST /messages', message, body => assert(JSON.parse(body).id > 100))
} finally {
  agent.destroy()
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const done = once(server, 'exit')
    server.kill()
    await done
  }
  if (created) execFileSync('dropdb', ['-h',loopback,'-p',pg.PGPORT,'-U',pg.PGUSER,db], { env: pg })
  rmSync(scratch, { recursive: true, force: true })
}
