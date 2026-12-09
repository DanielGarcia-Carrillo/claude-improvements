import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test } from 'vitest'

const coverage = fileURLToPath(new URL('./coverage.mjs', import.meta.url))

test('a run stopped before the checker removes its previous report', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'coverage-checks-'))
  try {
    const paths = ['tooling', 'app', 'other'].map((name) => {
      const directory = join(cwd, 'coverage/checks', name + '-cobertura-coverage')
      mkdirSync(directory, { recursive: true })
      writeFileSync(join(directory, 'normalized.xml'), '<coverage/>')
      writeFileSync(join(directory, 'changed.html'), '<p>Previous run</p>')
      return directory
    })
    writeFileSync(join(cwd, 'pnpm'), '#!/bin/sh\nexit 31\n', { mode: 0o755 })
    const result = spawnSync(process.execPath, [coverage], {
      cwd,
      env: { ...process.env, PATH: cwd + delimiter + (process.env['PATH'] ?? '') },
    })
    expect(result.status).toBe(31)
    expect(paths.map((path) => existsSync(join(path, 'normalized.xml')))).toEqual([false, true, true])
    expect(paths.map((path) => existsSync(join(path, 'changed.html')))).toEqual([false, true, true])
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
