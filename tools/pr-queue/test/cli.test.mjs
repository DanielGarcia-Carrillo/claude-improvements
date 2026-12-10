// The CLI end to end, with a temporary config and a fake `gh` that finds no PRs.

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../pr-queue.mjs', import.meta.url))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-queue-cli-'))
const fakeGh = path.join(dir, 'gh')
fs.writeFileSync(
  fakeGh,
  `#!${process.execPath}\nprocess.stdin.resume()\nprocess.stdin.on('end', () => console.log(JSON.stringify({ data: { search: { pageInfo: { hasNextPage: false }, nodes: [] } } })))\n`,
  { mode: 0o755 },
)
const config = (cfg) => {
  const file = path.join(dir, `config-${Object.keys(cfg).length}.json`)
  fs.writeFileSync(file, JSON.stringify(cfg))
  return file
}

function cli(args, cfgFile) {
  return new Promise((resolve) => {
    const env = { ...process.env, PR_QUEUE_CONFIG: cfgFile, PR_QUEUE_STATE: path.join(dir, 'state') }
    execFile(process.execPath, [CLI, ...args], { env, timeout: 20_000 }, (err, stdout, stderr) =>
      resolve({ code: err ? err.code : 0, stdout, stderr }),
    )
  })
}

after(() => fs.rmSync(dir, { recursive: true, force: true }))

test('refuses to start without a GitHub login', async () => {
  const r = await cli(['dump'], config({}))
  assert.equal(r.code, 2)
  assert.match(r.stderr, /Set "githubLogin"/)
})

test('prints usage for an unknown command', async () => {
  const r = await cli(['frobnicate'], config({ githubLogin: 'owner-human' }))
  assert.equal(r.code, 2)
  assert.match(r.stderr, /usage: pr-queue/)
})

test('dump prints every bucket and the graph summary', async () => {
  const cfgFile = config({
    githubLogin: 'owner-human',
    ghPath: fakeGh,
    linearTeams: [],
    desktopSessionsDir: path.join(dir, 'none'),
    codexIndex: path.join(dir, 'none.jsonl'),
    prWatchSubsDir: path.join(dir, 'none'),
  })
  const r = await cli(['dump'], cfgFile)
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /No linearTeams configured/)
  assert.match(r.stdout, /\(0\)/)
  assert.match(r.stdout, /graph: 0 nodes/)
})

// An unknown command, so a regression can't reach `install` and touch the real LaunchAgent.
test('rejects a port that is not 1 to 65535 before running any command', async () => {
  for (const port of ['0', '-1', 'abc', '70000', '']) {
    const r = await cli(['frobnicate', `--port=${port}`], config({ githubLogin: 'owner-human' }))
    assert.equal(r.code, 2)
    assert.match(r.stderr, /the port must be a whole number from 1 to 65535/)
  }
})
