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

const location = (line: number, column: number, end: number | null) => ({
  start: { line, column },
  end: { line, column: end },
})

test('application coverage remaps a browser snapshot before adding hits to the same TSX source', () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'application-coverage-')))
  try {
    const file = join(cwd, 'attribution.tsx')
    const unit = {
      path: file,
      statementMap: {
        0: location(2, 2, null),
        1: location(8, 2, null),
        2: location(12, 2, null),
      },
      s: { 0: 1, 1: 0, 2: 0 },
      fnMap: {},
      branchMap: {},
      f: {},
      b: {},
    }
    // Coordinates and mappings recorded by Vite's Istanbul instrumentation
    // for the same TSX source. Its browser-only hit is still on generated line 6.
    const splitFile = file + '?tsr-split=component'
    const browser = {
      ...unit,
      path: splitFile,
      statementMap: {
        0: location(3, 1, 64),
        1: location(6, 1, 67),
        2: location(9, 1, 64),
      },
      s: { 0: 0, 1: 1, 2: 0 },
      inputSourceMap: {
        version: 3,
        names: [],
        sources: [splitFile],
        mappings:
          ';AAAA,OAAO,SAAS,WAAW;CACzB,OAAO,qBAAC,QAAD,YAAM,YAAe;AAC9B;AAIA,OAAO,SAAS,cAAc;CAC5B,OAAO,qBAAC,QAAD,YAAM,eAAkB;AACjC;AAEA,OAAO,SAAS,cAAc;CAC5B,OAAO,qBAAC,QAAD,YAAM,YAAe;AAC9B',
      },
    }
    const browserFile = join(cwd, 'browser-only.tsx')
    const unseenFile = join(cwd, 'unseen.tsx')
    const unseen = { ...unit, statementMap: { 0: location(7, 0, 8) }, s: { 0: 0 } }
    const unitReport = {
      [file]: unit,
      [browserFile]: { ...unseen, path: browserFile },
      [unseenFile]: { ...unseen, path: unseenFile },
    }
    const browserReport = {
      [splitFile]: browser,
      [browserFile]: {
        ...unseen,
        path: browserFile,
        statementMap: { 0: location(4, 2, 9), 1: location(5, 2, 9) },
        s: { 0: 1, 1: 0 },
      },
    }
    writeFileSync(join(cwd, 'unit.json'), JSON.stringify(unitReport))
    writeFileSync(join(cwd, 'browser.json'), JSON.stringify(browserReport))
    const moduleUrl = new URL('./merge-application-coverage.mjs', import.meta.url).href
    const output = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `import { mergeApplicationCoverage } from ${JSON.stringify(moduleUrl)};
         const coverage = await mergeApplicationCoverage('unit.json', ['browser.json']);
         const files = ${JSON.stringify([file, browserFile, unseenFile])};
         console.log(JSON.stringify(files.map((file) => coverage.fileCoverageFor(file).getLineCoverage())));`,
      ],
      { cwd, encoding: 'utf8' },
    )
    const lines: unknown = JSON.parse(output)
    expect(lines).toEqual([{ 2: 1, 8: 1, 12: 0 }, { 4: 1, 5: 0 }, { 7: 0 }])
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('application coverage requires a browser snapshot alongside the build seeds', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'seed-directory-'))
  try {
    writeFileSync(join(cwd, 'seed-build.json'), '{}')
    writeFileSync(join(cwd, 'notes.txt'), 'not a snapshot')
    const moduleUrl = new URL('./merge-application-coverage.mjs', import.meta.url).href
    const output = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `import assert from 'node:assert/strict'
         import { basename } from 'node:path'
         import { writeFile } from 'node:fs/promises'
         import { browserCoverageReports } from ${JSON.stringify(moduleUrl)}
         await assert.rejects(browserCoverageReports(process.cwd()), /produced no coverage snapshots/)
         await writeFile('browser.json', '{}')
         const names = (await browserCoverageReports(process.cwd())).map((file) => basename(file)).sort()
         console.log(JSON.stringify(names))`,
      ],
      { cwd, encoding: 'utf8' },
    )
    const names: unknown = JSON.parse(output)
    expect(names).toEqual(['browser.json', 'seed-build.json'])
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
