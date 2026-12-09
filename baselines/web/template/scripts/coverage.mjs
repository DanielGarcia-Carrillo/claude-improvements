// Keep Vitest worker coverage and native Node subprocess coverage separate
// until both collectors have remapped their locations to source.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

import coverageMap from 'istanbul-lib-coverage'
import coverageReport from 'istanbul-lib-report'
import reports from 'istanbul-reports'

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: 'inherit', env })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

function readCoverage(file) {
  return coverageMap.createCoverageMap(JSON.parse(readFileSync(file, 'utf8')))
}

function observed(coverage) {
  return [...Object.values(coverage.s), ...Object.values(coverage.f), ...Object.values(coverage.b).flat()].some(
    (hits) => hits > 0,
  )
}

function reportTooling(unit, native) {
  const imported = new Set(unit.files())
  // For a file one runtime did not execute, use the executing runtime's
  // layout. c8's all-files fallback can count synthetic zero-hit lines.
  native.filter((file) => !imported.has(file) || observed(native.fileCoverageFor(file)))
  const executed = new Set(native.files())
  unit.filter((file) => !executed.has(file) || observed(unit.fileCoverageFor(file)))
  native.merge(unit)
  const context = coverageReport.createContext({ dir: 'coverage/tooling', coverageMap: native })
  for (const reporter of ['text', 'html', 'cobertura']) reports.create(reporter).execute(context)
}

const raw = resolve('coverage/node')
for (const path of [
  raw,
  'coverage/unit',
  'coverage/native',
  'coverage/tooling',
  'coverage/checks/tooling-cobertura-coverage',
])
  rmSync(path, { recursive: true, force: true })
mkdirSync(raw, { recursive: true })
run('pnpm', ['exec', 'vitest', 'run', '--coverage'], { ...process.env, NODE_V8_COVERAGE: raw })
run('pnpm', [
  'exec',
  'c8',
  'report',
  '--config',
  '.c8rc.json',
  '--temp-directory',
  raw,
  '--reports-dir',
  'coverage/native',
  '--reporter',
  'json',
])
reportTooling(readCoverage('coverage/unit/coverage-final.json'), readCoverage('coverage/native/coverage-final.json'))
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
