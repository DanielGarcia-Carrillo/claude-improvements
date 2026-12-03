// Node records native subprocess coverage for the tooling invoked by Vitest.
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: 'inherit', env })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

const raw = resolve('coverage/node')
rmSync(raw, { recursive: true, force: true })
rmSync('coverage/tooling', { recursive: true, force: true })
rmSync('coverage/checks/tooling-cobertura-coverage', { recursive: true, force: true })
mkdirSync(raw, { recursive: true })
run('pnpm', ['exec', 'vitest', 'run'], { ...process.env, NODE_V8_COVERAGE: raw })
run('pnpm', [
  'exec',
  'c8',
  'report',
  '--config',
  '.c8rc.json',
  '--temp-directory',
  raw,
  '--reports-dir',
  'coverage/tooling',
  '--reporter',
  'text',
  '--reporter',
  'html',
  '--reporter',
  'cobertura',
])
run('mise', [
  'exec',
  '--',
  'uv',
  'run',
  '--script',
  '--locked',
  'scripts/check-coverage.py',
  'coverage/tooling/cobertura-coverage.xml',
])
