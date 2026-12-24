// Disposable loopback client test. Both listeners use one new database.
// Never point this at a deployed Ember or reuse an application environment.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const binary = resolve(process.env.BENCH_BINARY || './rain-app')
const postgres = process.argv.includes('--postgres')
const session = process.argv.includes('--cookie') ? 'cookie' : 'database'
const clients = Number(process.env.BENCH_CLIENTS || 32)
assert(Number.isInteger(clients) && clients >= 2 && clients <= 128)
const host = '127.0.0.1'
const { PATH, PGPORT, PGUSER, PGPASSWORD } = process.env
const pg = { PATH, PGHOST: host, PGPORT, PGUSER, PGPASSWORD, PGDATABASE: 'postgres' }
const db = 'ember_retry_' + randomUUID().replaceAll('-', '')
const dir = mkdtempSync(join(tmpdir(), 'ember-retry-'))
const env = { PATH, HOME: dir, RAIN_TRACE:'1', RAIN_SESSION_STORE:session }
if (session === 'cookie') env.RAIN_SESSION_KEY = randomBytes(32).toString('hex')
const children = []
let created = false

function sql(statement) {
  const out = postgres
    ? execFileSync('psql', ['-XqAt','-v','ON_ERROR_STOP=1','-d',db,'-c',statement], {env:pg})
    : execFileSync('sqlite3', ['-cmd','.timeout 5000',env.RAIN_DB,statement], {env})
  return out.toString().trim()
}

async function start() {
  const probe = createServer().listen(0,host)
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise(resolve => probe.close(resolve))
  const child = spawn(binary, ['serve'], { cwd:dir, env:{...env,RAIN_PORT:String(port)}, stdio:'ignore' })
  children.push(child)
  const origin = 'http://' + host + ':' + port
  for (let i=0; i<100; i++) {
    assert.equal(child.exitCode,null)
    try {
      const ready = await fetch(origin+'/_rain/ready',{signal:AbortSignal.timeout(500)})
      if (ready.ok && await ready.text() === 'ready') return origin
    } catch {}
    await wait(50)
  }
  throw Error('Listener did not become ready')
}

async function call(origin, actor, path, data, key, method='POST') {
  const headers = { Origin:origin }
  if (actor.cookie) headers.Cookie = actor.cookie
  if (data) Object.assign(headers, { 'Content-Type':'application/json', 'X-CSRF-Token':actor.csrf })
  if (key !== undefined) headers['Idempotency-Key'] = key
  const response = await fetch(origin+path, {method:data?method:'GET',headers,
    body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(15000)})
  const cookie = response.headers.get('set-cookie')?.split(';')[0]
  if (cookie) actor.cookie = cookie
  const replayed = response.headers.get('idempotency-replayed')
  const body = await response.text()
  return {status:response.status,replayed,body,id:response.headers.get('x-request-id')}
}

// Run the generated TypeScript client against real listeners under Node 24.
// Bind the relative browser URLs to our loopback origin and simulate a cookie
// change in another tab. A retry must not create a post as the second actor.
async function checkClient(origin, writer, other) {
  const {api,newWriteKey,RainError} = await import('../rain_client.ts')
  const realFetch = globalThis.fetch
  let actor = writer, tokens = 0, posts = 0
  globalThis.fetch = (path,options) => {
    assert(path==='/auth/csrf' || path==='/messages')
    if (path==='/auth/csrf') tokens++
    else posts++
    return realFetch(origin+path,{...options,headers:{...options.headers,Cookie:actor.cookie,Origin:origin}})
  }
  try {
    const key = newWriteKey()
    const draft = {room_id:2,body:'Generated client retry'}
    assert.equal(JSON.stringify(key),'{}')
    const messages = await Promise.all([api.create_messages(draft,key),api.create_messages(draft,key)])
    assert.equal(messages[0].id,messages[1].id)
    assert.equal(tokens,1)
    actor = other
    await assert.rejects(api.create_messages(draft,key),e=>e instanceof RainError && e.status===403)
    await assert.rejects(api.create_messages(draft,JSON.parse(JSON.stringify(key))),TypeError)
    assert.equal(posts,3)
    assert.equal(tokens,1)
  } finally {
    globalThis.fetch = realFetch
  }
}

// Invalidate an authenticated grant while a duplicate waits for the room
// lock. Both providers must recheck it before returning the private result.
async function revokeWhileWaiting(origin, actor) {
  const body = {room_id:2,body:'In-flight retry'}
  const key = randomUUID()
  const submit = () => call(origin,actor,'/messages',body,key)
  assert.equal((await submit()).status,201)
  const locker = postgres
    ? spawn('psql',['-XqAt','-v','ON_ERROR_STOP=1','-d',db],{env:pg})
    : spawn('sqlite3',['-batch','-bail',env.RAIN_DB],{env})
  await once(locker,'spawn')
  const done = once(locker,'exit')
  let response
  try {
    locker.stdin.write(postgres?'BEGIN; SELECT id FROM rooms WHERE id=2 FOR UPDATE;\n':'BEGIN IMMEDIATE; SELECT 2;\n')
    const [ack] = await once(locker.stdout,'data',{signal:AbortSignal.timeout(5000)})
    assert.equal(ack.toString().trim(),'2')
    response = submit()
    if (postgres) {
      let waiting = false
      for (let i=0;i<40 && !waiting;i++) {
        await wait(10)
        waiting = sql("SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'") !== '0'
      }
      assert(waiting)
    } else await wait(40)
    locker.stdin.end('DELETE FROM rain_access WHERE account_id=2; COMMIT;\n')
  } finally {
    if (!locker.stdin.writableEnded) locker.stdin.end('ROLLBACK;\n')
    const [code] = await done
    assert.equal(code,0)
  }
  const denied = await response
  assert(denied.status===403 || (!postgres && denied.status===401))
  assert.equal(denied.replayed,null)
  assert(!denied.body.includes(body.body))
  return denied.status
}

async function register(origin,name) {
  const actor = {}
  const csrf = async () => JSON.parse((await call(origin,actor,'/auth/csrf')).body).token
  actor.csrf = await csrf()
  assert.equal((await call(origin,actor,'/auth/register',{name,password:randomUUID()})).status,200)
  actor.csrf = await csrf()
  return actor
}

try {
  if (postgres) {
    assert(/^[A-Za-z_][A-Za-z_0-9]*$/.test(PGUSER || ''))
    assert(/^[0-9]+$/.test(PGPORT || '') && PGPASSWORD)
    execFileSync('createdb',['-h',host,'-p',PGPORT,'-U',PGUSER,db],{env:pg})
    created = true
    env.RAIN_DATABASE_URL = 'postgres://'+PGUSER+':'+encodeURIComponent(PGPASSWORD)+'@'+host+':'+PGPORT+'/'+db+'?sslmode=disable'
  } else env.RAIN_DB = join(dir,'writes.db')
  const cli = (...args) => JSON.parse(execFileSync(binary,args,{cwd:dir,env,encoding:'utf8'}))
  assert(cli('migrate').runtime.ready)
  assert(cli('migrate').runtime.ready)
  assert.equal(cli('doctor').write_cleanup_lag_seconds,0)
  const origins = [await start(),await start()]
  const owner = await register(origins[0],'Owner')
  const writer = await register(origins[1],'Writer')
  const room = {name:'Private',visibility:'closed',user_ids:[2]}
  assert.equal((await call(origins[0],owner,'/rooms',room)).status,201)
  assert.equal((await call(origins[0],owner,'/rooms',{name:'Public',visibility:'open'})).status,201)
  const key = randomUUID()
  const data = {room_id:1,body:'Retry marker @Owner'}
  const send = (i,payload=data,token=key) => call(origins[i%2],writer,'/messages',payload,token)
  const race = operation => Promise.all(Array.from({length:clients},(_,i)=>operation(i)))
  const batch = await race(i=>send(i))
  assert(batch.every(r => r.status===201 && r.body===batch[0].body))
  assert.equal(batch.filter(r=>r.replayed===null).length,1)
  assert.equal(batch.filter(r=>r.replayed==='true').length,clients-1)
  const sequence = sql('SELECT seq FROM rain_live_clock')
  const again = await send(1)
  assert.equal(again.replayed,'true')
  assert.equal(sql('SELECT seq FROM rain_live_clock'),sequence)
  for (const table of ['messages','rain_jobs','rain_pending','rain_search','rain_writes']) {
    assert.equal(sql('SELECT count(*) FROM '+table),'1',table)
  }
  assert.equal(sql("SELECT count(*) FROM rain_pending WHERE account_id=1 AND alert=1"),'1')
  const explain = (request, state) => {
    const report = cli('explain',request.id)
    assert.equal(report.write.state,state)
    const text = JSON.stringify(report)
    assert(!text.includes(key) && !text.includes(data.body) && !text.includes(writer.csrf))
    return report
  }
  assert.equal(explain(batch.find(r=>!r.replayed),'committed').jobs.length,1)
  assert.equal(explain(again,'replayed').jobs.length,0)
  assert(cli('replay',again.id).matched)
  assert(cli('replay',again.id,'--test','retry_tests.blood').ok)
  const fixture = readFileSync(join(dir,'retry_tests.blood'),'utf8')
  assert(fixture.includes('WriteReplayed') && !fixture.includes(key) && !fixture.includes(data.body))
  const other = randomUUID()
  const mixed = await race(i=>send(i,{...data,room_id:i%2+1},other))
  assert.equal(mixed.filter(r=>r.status===409).length,Math.floor(clients/2) + (mixed[0].status===409?clients%2:0))
  assert(mixed.every(r=>r.status===201 || r.status===409))
  assert.equal(mixed.filter(r=>r.status===201 && !r.replayed).length,1)
  assert.equal(sql('SELECT count(*) FROM messages'),'2')
  assert.equal(sql("SELECT count(*) FROM rain_jobs WHERE queue='chat'"),'2')
  const conflict = await send(0,{...data,body:'changed'})
  assert.equal(conflict.status,409)
  explain(conflict,'input_conflict')
  assert(cli('replay',conflict.id).matched)
  const malformed = await send(1,data,'short')
  assert.equal(malformed.status,400)
  explain(malformed,'invalid_key')
  assert(cli('replay',malformed.id).matched)
  const secondActor = await call(origins[1],owner,'/messages',data,key)
  assert.equal(secondActor.status,201)
  assert.equal(secondActor.replayed,null)
  assert.equal(sql('SELECT count(*) FROM rain_writes'),'3')
  assert.equal((await call(origins[0],owner,'/rooms/1',{...room,user_ids:[]},undefined,'PUT')).status,200)
  const blocked = await send(1)
  assert.equal(blocked.status,403)
  assert(!blocked.body.includes(data.body))
  explain(blocked,'denied')
  assert.equal(sql('SELECT count(*) FROM messages'),'3')
  await checkClient(origins[0],writer,owner)
  assert.equal(sql('SELECT count(*) FROM messages'),'4')
  const inFlight = await revokeWhileWaiting(origins[0],writer)
  assert.equal(sql('SELECT count(*) FROM messages'),'5')
  for (let i=0;i<5;i++) assert(cli('jobs','run','chat').completed)
  sql('UPDATE rain_writes SET expires='+ (Math.floor(Date.now()/1000)-10))
  assert(cli('doctor').write_cleanup_lag_seconds>=10)
  console.log(JSON.stringify({ok:true,database:postgres?'postgres':'sqlite',session,listeners:2,clients,
    creations:1,replays:clients-1,conflicts:mixed.filter(r=>r.status===409).length,revoked:blocked.status,inFlight}))
} finally {
  await Promise.all(children.map(async child=>{
    if (child.exitCode!==null || child.signalCode!==null) return
    const exited=once(child,'exit')
    child.kill()
    await exited
  }))
  if (created) execFileSync('dropdb',['-h',host,'-p',PGPORT,'-U',PGUSER,db],{env:pg})
  rmSync(dir,{recursive:true,force:true})
}
