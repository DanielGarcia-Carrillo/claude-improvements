import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test } from 'vitest'

const c8 = fileURLToPath(import.meta.resolve('c8/bin/c8.js'))
const config = fileURLToPath(new URL('../.c8rc.json', import.meta.url))

test('tooling coverage counts executed child scripts and unloaded JavaScript files', () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'tooling-coverage-')))
  try {
    const scripts = join(cwd, 'scripts')
    mkdirSync(scripts)
    for (const name of ['used.mjs', 'unloaded.mjs', 'unloaded.js', 'coverage.mjs']) {
      writeFileSync(join(scripts, name), 'globalThis.fixture = 1\n')
    }
    const raw = join(cwd, 'raw')
    const { NODE_V8_COVERAGE: _coverage, ...env } = process.env
    execFileSync(process.execPath, ['scripts/used.mjs'], {
      cwd,
      env: { ...env, NODE_V8_COVERAGE: raw },
    })
    execFileSync(
      process.execPath,
      [c8, 'report', '--config', config, '--temp-directory', raw, '--reporter', 'json-summary'],
      { cwd, env },
    )
    const report: unknown = JSON.parse(readFileSync(join(cwd, 'coverage/coverage-summary.json'), 'utf8'))
    expect(report).toMatchObject({
      [join(scripts, 'used.mjs')]: { lines: { covered: 1, total: 1 } },
      [join(scripts, 'unloaded.mjs')]: { lines: { covered: 0, total: 1 } },
      [join(scripts, 'unloaded.js')]: { lines: { covered: 0, total: 1 } },
    })
    expect(report).not.toHaveProperty([join(scripts, 'coverage.mjs')])
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
