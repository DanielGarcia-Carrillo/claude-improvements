import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import coverageMap from 'istanbul-lib-coverage'
import sourceMaps from 'istanbul-lib-source-maps'

function observed(file) {
  return [...Object.values(file.s), ...Object.values(file.f), ...Object.values(file.b).flat()].some((hits) => hits > 0)
}

export async function browserCoverageReports(directory) {
  const snapshots = (await readdir(directory)).filter((name) => name.endsWith('.json'))
  if (!snapshots.some((name) => !name.startsWith('seed-'))) {
    throw new Error('The instrumented Playwright run produced no coverage snapshots.')
  }
  return snapshots.map((name) => join(directory, name))
}

export async function mergeApplicationCoverage(unitReport, browserReports) {
  const combined = coverageMap.createCoverageMap(JSON.parse(await readFile(unitReport, 'utf8')))
  const browser = coverageMap.createCoverageMap({})
  const sources = sourceMaps.createSourceMapStore()
  for (const report of browserReports) {
    const raw = coverageMap.createCoverageMap(JSON.parse(await readFile(report, 'utf8')))
    for (const file of raw.files()) {
      const map = raw.fileCoverageFor(file).data.inputSourceMap
      if (map) {
        map.sources = map.sources.map((source) => source.replace(/\?tsr-split=[^/]*$/, ''))
      }
    }
    // Browser builds record transformed coordinates. Remap each snapshot
    // before merging with Vitest's coverage, which already uses source lines.
    browser.merge(await sources.transformCoverage(raw))
  }
  // Browser build seeds enumerate compiled modules, including lazy chunks
  // never loaded by Playwright. Their remapped counters supply the denominator
  // for files Vitest did not execute, avoiding its synthetic fallback layout.
  const browserFiles = new Set(browser.files())
  combined.filter((file) => !browserFiles.has(file) || observed(combined.fileCoverageFor(file)))
  combined.merge(browser)
  return combined
}
