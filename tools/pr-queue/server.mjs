// Local dashboard server: binds to 127.0.0.1 only, refreshes while a page is open, and keeps the
// last good snapshot so a failing source shows as stale data rather than an empty page.

import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { assemble, fetchInputs } from './lib/build.mjs'
import { STATE_DIR } from './lib/config.mjs'
import { makeGh } from './lib/github.mjs'
import { makeLinear, readKeychain } from './lib/linear.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PAGE = path.join(HERE, 'public/index.html')
const SCRIPT = path.join(HERE, 'public/app.js')
const SNOOZE_FILE = path.join(STATE_DIR, 'snoozed.json')

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writePrivate(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, data, { mode: 0o600 })
  fs.renameSync(tmp, file)
}

// No file means no snoozes. A file that doesn't parse is kept: the snoozes are off (with a
// warning) until the next snooze moves it to snoozed.json.bad and writes a fresh one.
function loadSnoozes() {
  let text
  try {
    text = fs.readFileSync(SNOOZE_FILE, 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return { snoozes: {}, bad: false }
    throw e
  }
  try {
    const snoozes = JSON.parse(text)
    if (snoozes && typeof snoozes === 'object' && !Array.isArray(snoozes)) return { snoozes, bad: false }
  } catch {
    // reported below
  }
  return { snoozes: {}, bad: true }
}

const BAD_SNOOZES = `${SNOOZE_FILE} is not a JSON object, so snoozes are off; the next snooze moves it to snoozed.json.bad.`

function withSnoozes(cfg, inputs) {
  const { snoozes, bad } = loadSnoozes()
  return {
    ...assemble({ cfg, ...inputs, snoozes }),
    warnings: bad ? [...inputs.warnings, BAD_SNOOZES] : inputs.warnings,
  }
}

// One refresh at a time; returns the snapshot. Shared by the server and `dump`.
export function makeRefresher(cfg) {
  const gh = makeGh(cfg)
  let inputs = null
  let running = null
  return {
    get inputs() {
      return inputs
    },
    async refresh() {
      if (running) return running
      running = (async () => {
        const key = cfg.linearTeams.length ? await readKeychain(cfg.linearKeychainService) : null
        inputs = await fetchInputs(cfg, { gh, linear: key ? makeLinear(key) : null })
        return withSnoozes(cfg, inputs)
      })().finally(() => (running = null))
      return running
    },
    // Re-classify from the last fetch, e.g. after a snooze; no network.
    reassemble() {
      return inputs ? withSnoozes(cfg, inputs) : null
    },
    get refreshing() {
      return Boolean(running)
    },
  }
}

export function serve(cfg) {
  const cacheFile = path.join(STATE_DIR, 'queue.json')
  const refresher = makeRefresher(cfg)
  let snapshot = readJson(cacheFile, null)
  let lastError = null
  let lastSuccessAt = snapshot?.generatedAt || null
  let lastPoll = 0
  let lastRequest = Date.now()
  let refreshStartedAt = null

  const refresh = () => {
    if (!refresher.refreshing) refreshStartedAt = new Date().toISOString()
    return refresher
      .refresh()
      .then((s) => {
        snapshot = s
        lastError = null
        lastSuccessAt = s.generatedAt
        writePrivate(cacheFile, JSON.stringify(s))
        return s
      })
      .catch((e) => {
        lastError = e.message
        console.error(`refresh failed: ${e.message}`)
      })
  }

  const allowedHosts = new Set([`127.0.0.1:${cfg.port}`, `localhost:${cfg.port}`])
  const server = http.createServer(async (req, res) => {
    lastRequest = Date.now()
    // Only this machine's browser, by name: blocks DNS-rebinding pages from reading the data.
    if (!allowedHosts.has(req.headers.host || '')) return send(res, 421, 'text/plain', 'wrong host')
    let url
    try {
      url = new URL(req.url, `http://${req.headers.host}`)
    } catch {
      return send(res, 400, 'text/plain', 'bad request target')
    }
    try {
      if (req.method === 'GET' && url.pathname === '/')
        return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(PAGE))
      if (req.method === 'GET' && url.pathname === '/app.js')
        return send(res, 200, 'text/javascript; charset=utf-8', fs.readFileSync(SCRIPT))
      if (req.method === 'GET' && url.pathname === '/api/queue') {
        lastPoll = Date.now()
        if (!snapshot && !refresher.refreshing) void refresh() // refresh() catches and records its own errors
        return sendJson(res, 200, {
          snapshot,
          refreshing: refresher.refreshing,
          refreshStartedAt,
          lastError,
          lastSuccessAt,
        })
      }
      if (req.method === 'POST') {
        // A custom header makes cross-site form posts impossible (they can't set it).
        if (req.headers['x-pr-queue'] !== '1') return send(res, 403, 'text/plain', 'missing header')
        if (url.pathname === '/api/refresh') {
          void refresh()
          return sendJson(res, 202, { refreshing: true })
        }
        if (url.pathname === '/api/snooze') {
          const body = JSON.parse((await readBody(req)) || '{}')
          if (typeof body.key !== 'string') return sendJson(res, 400, { error: 'key required' })
          const { snoozes, bad } = loadSnoozes()
          if (bad) fs.renameSync(SNOOZE_FILE, `${SNOOZE_FILE}.bad`)
          if (body.headSha) snoozes[body.key] = String(body.headSha)
          else delete snoozes[body.key]
          writePrivate(SNOOZE_FILE, JSON.stringify(snoozes, null, 1))
          const re = refresher.reassemble()
          if (re) snapshot = re
          return sendJson(res, 200, { ok: true })
        }
      }
      send(res, 404, 'text/plain', 'not found')
    } catch (e) {
      // A body over the limit stops being read; closing the connection after the response keeps
      // the rest from being parsed as another request.
      if (e.status === 413) res.setHeader('connection', 'close')
      sendJson(res, e.status || 500, { error: e.message })
    }
  })

  server.listen(cfg.port, '127.0.0.1', () => {
    console.log(`pr-queue on http://127.0.0.1:${cfg.port}`)
    void refresh()
  })
  setInterval(() => {
    if (Date.now() - lastPoll < cfg.activeMinutes * 60_000) void refresh()
  }, cfg.refreshMinutes * 60_000).unref()
  if (cfg.idleExitMinutes > 0)
    setInterval(() => {
      if (Date.now() - lastRequest > cfg.idleExitMinutes * 60_000) {
        console.log('idle; exiting')
        process.exit(0)
      }
    }, 60_000).unref()
  return server
}

function send(res, status, type, body) {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:",
  })
  res.end(body)
}

const sendJson = (res, status, obj) => send(res, status, 'application/json', JSON.stringify(obj))

const BODY_LIMIT = 10_000

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    let over = false
    req.on('data', (d) => {
      if (over) return
      data += d
      if (data.length > BODY_LIMIT) {
        over = true
        reject(Object.assign(new Error(`request body over ${BODY_LIMIT} bytes`), { status: 413 }))
      }
    })
    req.on('end', () => {
      if (!over) resolve(data)
    })
    req.on('error', reject)
  })
}
