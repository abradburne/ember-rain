import { spawn, execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { statSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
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
const recover = process.argv.includes('--recover')
if (recover) assert(!postgres && only === 'POST /messages' && !process.env.BENCH_LOCK_MS)
let confirmed = 0
const pages = process.env.BENCH_CHECKPOINT_PAGES
const history = process.env.BENCH_HISTORY
const lock = process.env.BENCH_LOCK_MS
const refresh = 'GET /rooms/1/messages [refresh]'
const reads = ['GET /chat/1','GET /rooms/1/messages','GET /chat/1 [visit]','GET /rooms/1/messages [fragment]',refresh]
if (history) assert(['recent','dormant'].includes(history))
if (lock) assert(!postgres && !history && !only && !tracing && /^[1-9][0-9]*$/.test(lock) && Number(lock) <= 2000)
if (only) assert(reads.includes(only) || (!history && ['GET /attachments/1','POST /messages'].includes(only)))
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

function call(path, body, status = 200, filename = '', extra = {}, capture) {
  const headers = { Origin: 'http://' + loopback + ':' + port, Cookie: cookie, ...extra }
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
        if (capture) capture(res.headers)
        ok(Buffer.concat(chunks))
      })
    })
    req.on('error', fail)
    req.end(payload)
  })
}

// Bulk seed reads only. Each layout has 40k rows in the chosen room and
// 40k in another user's private room, on top of the ordinary HTTP fixtures.
async function seedHistory() {
  const blocks = [1,2]
  if (history === 'recent') blocks.reverse()
  const inserts = blocks.map((id, batch) => `
    WITH RECURSIVE i(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM i WHERE x<40000)
    INSERT INTO messages(id,room_id,creator_id,body,sent_at)
      SELECT ${101 + batch * 40000}+x,${id},${id},'${id === 1 ? 'Benchmark message' : 'Hidden canary'}',1700000000000+x FROM i ORDER BY x;
  `).join('')
  const input = `
    BEGIN;
    INSERT INTO users(id,name) VALUES(2,'Other');
    INSERT INTO rooms(id,name,creator_id,visibility,label) VALUES(2,'hidden',2,'closed','hidden');
    INSERT INTO memberships(id,room_id,user_id) VALUES(2,2,2);
    ${inserts}
    COMMIT;
  `
  if (postgres) execFileSync('psql', ['-X','-q','-v','ON_ERROR_STOP=1','-d',db],
    { env: pg, input: input + 'ANALYZE messages;' })
  else execFileSync('sqlite3', ['-batch','-bail',env.RAIN_DB], { env, input: 'PRAGMA foreign_keys=ON;\n' + input })
  await call('/chat/2', undefined, 403)
  await call('/rooms/2/messages', undefined, 403)
  const anchor = history === 'recent' ? 60000 : 20000
  const hidden = history === 'recent' ? 20000 : 60000
  assert.deepEqual(JSON.parse(await call('/rooms/1/messages?cursor=around:' + hidden)), [])
  for (const [cursor, newest] of [['before',anchor-1],['after',anchor+100],['around',anchor+49]]) {
    checkHistory(await call('/rooms/1/messages?cursor=' + cursor + ':' + anchor), newest)
  }
}

function checkHistory(body, newest) {
  const rows = JSON.parse(body)
  assert.equal(rows.length, 100)
  if (history) assert(rows.every((row, i) =>
    row.room_id === 1 && row.id === newest - i && row.body === 'Benchmark message'))
}

// One fresh session, no pending flash. A normal read should finish before
// this independent SQLite writer releases its reservation.
async function readWhileWriting() {
  await call('/chat/1')
  const writer = spawn('sqlite3', ['-batch','-bail',env.RAIN_DB], { env, cwd: scratch })
  await once(writer, 'spawn')
  const done = once(writer, 'exit')
  let timer, released = false
  function release() {
    if (!released && writer.stdin.writable) writer.stdin.end('ROLLBACK;\n')
    released = true
  }
  try {
    writer.stdin.write('BEGIN IMMEDIATE; SELECT 42;\n')
    const [ack] = await once(writer.stdout, 'data', {signal: AbortSignal.timeout(5000)})
    assert.equal(ack.toString().trim(), '42')
    timer = setTimeout(release, Number(lock))
    const start = performance.now()
    const page = await call('/chat/1')
    const elapsed = performance.now() - start
    assert(page.includes('Benchmark message'))
    console.log(JSON.stringify({ route:'GET /chat/1', lock_ms:Number(lock),
      before_release:!released, elapsed_ms:Number(elapsed.toFixed(2)) }))
  } finally {
    clearTimeout(timer)
    release()
    const [code] = await done
    assert.equal(code, 0)
  }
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
  if (recover) confirmed = times.length + 12 + 101 // timed writes, warmup, initial messages including the file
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
  console.log(JSON.stringify({ database: postgres ? 'postgres' : 'sqlite', clients: lock ? 1 : clients, seconds: lock ? undefined : seconds, history,
    tracing, checkpoint_pages: pages ? Number(pages) : undefined, cpu: cpus()[0].model, node: process.version, sha256: hash }))
  if (lock) await readWhileWriting()
  else {
    if (history) await seedHistory()
    await measure('GET /chat/1', () => call('/chat/1'), body => {
      assert(body.includes('<html') && body.includes('Benchmark message') && !body.includes('Hidden canary'))
    })
    await measure('GET /rooms/1/messages', () => call('/rooms/1/messages'), body => {
      checkHistory(body, history === 'recent' ? 80101 : 40101)
    })
    if (only || history) {
      await measure('GET /chat/1 [visit]', () => call('/chat/1',undefined,200,'',{'X-Inertia':'true'}),
        body => assert.equal(JSON.parse(body).props.room_id, 1))
      await measure('GET /rooms/1/messages [fragment]',
        () => call('/rooms/1/messages',undefined,200,'',{'HX-Request':'true'}),
        body => assert(body.includes('<article>') && body.includes('Benchmark message') && !body.includes('Hidden canary')))
      if (only === refresh) {
        const headers = {'HX-Request':'true','X-Rain-Fragment':'*'}
        const first = await call('/rooms/1/messages',undefined,200,'',headers, h => {
          headers['X-Rain-Fragment'] = h['x-rain-fragment']
        })
        assert(first.includes('Benchmark message') && !first.includes('Hidden canary'))
        assert.match(headers['X-Rain-Fragment'], /^[0-9a-f]{64}$/)
        await measure(refresh, () => call('/rooms/1/messages',undefined,204,'',headers),
          body => assert.equal(body.length, 0))
      }
    }
    if (!history) {
      await measure('GET /attachments/1', () => call('/attachments/' + file.id), body => {
        assert(body.equals(original))
      })
      await measure('POST /messages', message, body => assert(JSON.parse(body).id > 100))
    }
  }
} finally {
  agent.destroy()
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const done = once(server, 'exit')
    server.kill(recover ? 'SIGKILL' : 'SIGTERM')
    await done
  }
  if (recover && confirmed) {
    const wal_bytes = statSync(env.RAIN_DB + '-wal').size
    const report = execFileSync('sqlite3', ['-batch','-bail',env.RAIN_DB,
      'PRAGMA integrity_check; PRAGMA foreign_key_check; SELECT count(*) FROM messages;'],
      {env, encoding:'utf8'}).trim().split('\n')
    assert.deepEqual(report, ['ok', String(confirmed)])
    assert(run('status').runtime.ready)
    console.log(JSON.stringify({ recovered:confirmed, integrity:'ok', wal_bytes }))
  }
  if (created) execFileSync('dropdb', ['-h',loopback,'-p',pg.PGPORT,'-U',pg.PGUSER,db], { env: pg })
  rmSync(scratch, { recursive: true, force: true })
}
