// Run the suite once: Vitest collects application/browser coverage, and raw
// V8 files also retain native Node subprocesses used by hook/script tests.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { mergeApplicationCoverage } from './merge-application-coverage.mjs'

const measureApplication = process.argv.includes('--application')
const outputs = ['coverage/node', 'coverage/tooling', 'coverage/checks/tooling-cobertura-coverage']
if (measureApplication)
  outputs.push(
    'coverage/istanbul',
    'coverage/merged',
    'coverage/unit',
    'coverage/browser-build',
    'coverage/app',
    'coverage/checks/app-cobertura-coverage',
  )
for (const output of outputs) rmSync(output, { recursive: true, force: true })
mkdirSync('coverage/node', { recursive: true })
function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: 'inherit', env })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
run('pnpm', ['exec', 'vitest', 'run', ...(measureApplication ? ['--coverage'] : [])], {
  ...process.env,
  NODE_V8_COVERAGE: resolve('coverage/node'),
})
run('pnpm', [
  'exec',
  'c8',
  'report',
  '--config',
  '.c8rc.json',
  '--temp-directory',
  'coverage/node',
  '--reports-dir',
  'coverage/tooling',
  '--reporter',
  'text',
  '--reporter',
  'html',
  '--reporter',
  'cobertura',
])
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
  mkdirSync('coverage/istanbul', { recursive: true })
  const vitestReport = 'coverage/unit/coverage-final.json'
  if (!existsSync(vitestReport)) {
    throw new Error(`Missing ${vitestReport}. Check that Vitest's coverage reporters include json.`)
  }
  // Instrumented output has its own directory. The ordinary `pnpm e2e` in
  // verify subsequently checks the production build and creates deploy's dist/.
  run('pnpm', ['exec', 'playwright', 'test'], {
    ...process.env,
    COVERAGE_BUILD: '1',
    E2E_RUN_DIR: 'coverage/browser-build',
  })
  const browserReports = readdirSync('coverage/istanbul')
    .filter((path) => path.endsWith('.json'))
    .map((path) => join('coverage/istanbul', path))
  if (!browserReports.some((report) => !report.includes('/seed-'))) {
    throw new Error('The instrumented Playwright run produced no coverage snapshots.')
  }
  const application = await mergeApplicationCoverage(vitestReport, browserReports)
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
