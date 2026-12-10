// The HTTP server on a free port, with its state in a temporary folder and no GitHub access.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-queue-test-'))
let server
let port

const freePort = () =>
  new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port: p } = probe.address()
      probe.close(() => resolve(p))
    })
  })

function request(method, pathname, { host = `127.0.0.1:${port}`, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: pathname, headers: { host, ...headers } },
      (res) => {
        let text = ''
        res.on('data', (d) => (text += d))
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
      },
    )
    req.on('error', reject)
    req.end(body)
  })
}

before(async () => {
  // STATE_DIR is read when config.mjs loads, so set it before importing the server.
  process.env.PR_QUEUE_STATE = stateDir
  const { DEFAULTS } = await import('../lib/config.mjs')
  const { serve } = await import('../server.mjs')
  port = await freePort()
  const cfg = {
    ...DEFAULTS,
    githubLogin: 'owner-human',
    refOwners: ['owner-human'],
    priorityLabels: {},
    ghPath: path.join(stateDir, 'no-gh'),
    linearTeams: [],
    idleExitMinutes: 0,
    port,
  }
  server = serve(cfg)
  await new Promise((resolve) => server.once('listening', resolve))
})

after(() => {
  server?.close()
  fs.rmSync(stateDir, { recursive: true, force: true })
})

test('only answers requests addressed to this machine', async () => {
  assert.equal((await request('GET', '/', { host: 'evil.example' })).status, 421)
  assert.equal((await request('GET', '/', { host: `localhost:${port}` })).status, 200)
})

test('serves the page and its script under a self-only script policy', async () => {
  const page = await request('GET', '/')
  assert.equal(page.status, 200)
  assert.match(page.text, /<script src="\/app.js"><\/script>/)
  assert.match(page.headers['content-security-policy'], /script-src 'self'/)
  const script = await request('GET', '/app.js')
  assert.equal(script.status, 200)
  assert.match(script.headers['content-type'], /^text\/javascript/)
  assert.equal(script.headers['x-content-type-options'], 'nosniff')
})

test('reports a failed refresh instead of failing the request', async () => {
  let queue
  for (let i = 0; i < 50; i++) {
    queue = JSON.parse((await request('GET', '/api/queue')).text)
    if (queue.lastError) break
    await new Promise((r) => setTimeout(r, 20))
  }
  assert.equal(queue.snapshot, null)
  assert.match(queue.lastError, /no-gh not found/)
})

test('POSTs need the custom header', async () => {
  assert.equal((await request('POST', '/api/refresh')).status, 403)
  const ok = await request('POST', '/api/refresh', { headers: { 'x-pr-queue': '1' } })
  assert.equal(ok.status, 202)
})

test('snoozes are validated and written to the state folder', async () => {
  const post = (body) => request('POST', '/api/snooze', { headers: { 'x-pr-queue': '1' }, body })
  assert.equal((await post('{}')).status, 400)
  assert.equal((await post('not json')).status, 500)
  assert.equal((await post(JSON.stringify({ key: 'o/r#1', headSha: 'abc' }))).status, 200)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(stateDir, 'snoozed.json'), 'utf8')), { 'o/r#1': 'abc' })
  assert.equal((await post(JSON.stringify({ key: 'o/r#1' }))).status, 200)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(stateDir, 'snoozed.json'), 'utf8')), {})
})

test('a snoozed.json that does not parse is moved aside on the next snooze', async () => {
  const file = path.join(stateDir, 'snoozed.json')
  fs.writeFileSync(file, '{ not json')
  const post = (body) => request('POST', '/api/snooze', { headers: { 'x-pr-queue': '1' }, body })
  assert.equal((await post(JSON.stringify({ key: 'o/r#2', headSha: 'def' }))).status, 200)
  assert.equal(fs.readFileSync(`${file}.bad`, 'utf8'), '{ not json')
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { 'o/r#2': 'def' })
  fs.rmSync(file)
  // A missing file is no snoozes, not an error.
  assert.equal((await post(JSON.stringify({ key: 'o/r#3', headSha: 'abc' }))).status, 200)
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { 'o/r#3': 'abc' })
})

test('a body over the limit gets a 413 and the connection closes', async () => {
  const r = await request('POST', '/api/snooze', { headers: { 'x-pr-queue': '1' }, body: 'x'.repeat(20_000) })
  assert.equal(r.status, 413)
  assert.equal(r.headers.connection, 'close')
  assert.match(r.text, /over 10000 bytes/)
})

test('unknown paths and unparsable targets', async () => {
  assert.equal((await request('GET', '/nope')).status, 404)
  assert.equal((await request('GET', '//[')).status, 400)
})
