// Keep Vitest worker coverage and native Node subprocess coverage separate
// until both collectors have remapped their locations to source.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'

import coverageMap from 'istanbul-lib-coverage'
import coverageReport from 'istanbul-lib-report'
import reports from 'istanbul-reports'

import { browserCoverageReports, mergeApplicationCoverage } from './merge-application-coverage.mjs'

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

const measureApplication = process.argv.includes('--application')
const raw = resolve('coverage/node')
const outputs = [
  raw,
  'coverage/unit',
  'coverage/native',
  'coverage/tooling',
  'coverage/checks/tooling-cobertura-coverage',
]
if (measureApplication) {
  outputs.push(
    'coverage/istanbul',
    'coverage/merged',
    'coverage/browser-build',
    'coverage/app',
    'coverage/checks/app-cobertura-coverage',
  )
}
for (const path of outputs) rmSync(path, { recursive: true, force: true })
mkdirSync(raw, { recursive: true })
run('pnpm', ['exec', 'vitest', 'run', '--coverage'], {
  ...process.env,
  COVERAGE_APPLICATION: measureApplication ? '1' : '0',
  NODE_V8_COVERAGE: raw,
})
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
const unitFile = 'coverage/unit/coverage-final.json'
const fromApplication = (file) => resolve(file).startsWith(resolve('src') + sep)
const tooling = readCoverage(unitFile)
tooling.filter((file) => !fromApplication(file))
reportTooling(tooling, readCoverage('coverage/native/coverage-final.json'))

function check(report) {
  run('mise', [
    'exec',
    '--',
    'uv',
    'run',
    '--script',
    '--locked',
    'scripts/check-coverage.py',
    `coverage/${report}/cobertura-coverage.xml`,
  ])
}

check('tooling')
if (measureApplication) {
  const unit = readCoverage(unitFile)
  unit.filter(fromApplication)
  const unitApplication = 'coverage/unit/application.json'
  writeFileSync(unitApplication, JSON.stringify(unit))

  // Keep ordinary Playwright on the uninstrumented production build.
  mkdirSync('coverage/istanbul', { recursive: true })
  run('pnpm', ['exec', 'playwright', 'test'], {
    ...process.env,
    COVERAGE_BUILD: '1',
    E2E_RUN_DIR: 'coverage/browser-build',
  })
  const browserReports = await browserCoverageReports('coverage/istanbul')
  const application = await mergeApplicationCoverage(unitApplication, browserReports)
  mkdirSync('coverage/merged', { recursive: true })
  writeFileSync('coverage/merged/coverage.json', JSON.stringify(application))
  run('pnpm', [
    'exec',
    'nyc',
    'report',
    '--temp-dir',
    'coverage/merged',
    '--report-dir',
    'coverage/app',
    '--reporter',
    'text',
    '--reporter',
    'html',
    '--reporter',
    'cobertura',
  ])
  check('app')
}
