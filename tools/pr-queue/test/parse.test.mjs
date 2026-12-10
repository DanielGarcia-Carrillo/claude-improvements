import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseGithubRefs, parseIssueKeys, parseVerdicts, prKeyFromUrl, shaMatches } from '../lib/parse.mjs'
import { HEAD } from './fixtures.mjs'

test('verdicts: bold header with a verifier label', () => {
  assert.deepEqual(parseVerdicts('**Verify a1b2c3d4: CLEAN** · fresh-verifier\n\nBody'), [
    { sha: 'a1b2c3d4', verdict: 'CLEAN', label: 'fresh-verifier' },
  ])
})

test('verdicts: heading form, FINDINGS, no label, several in one body', () => {
  const body = 'intro\n## Verify a1b2c3d: FINDINGS\n1. x\n**Verify 0123456789abcdef: CLEAN**'
  assert.deepEqual(parseVerdicts(body), [
    { sha: 'a1b2c3d', verdict: 'FINDINGS', label: null },
    { sha: '0123456789abcdef', verdict: 'CLEAN', label: null },
  ])
})

test('verdicts: a findings count after the dot is not a verifier name', () => {
  assert.equal(parseVerdicts('**Verify a1b2c3d4: CLEAN** · 0 blocking findings.')[0].label, null)
})

test("verdicts: mentions inside a sentence or without a verdict don't count", () => {
  assert.deepEqual(parseVerdicts('See the earlier **Verify a1b2c3d4: CLEAN** comment'), [])
  assert.deepEqual(parseVerdicts('**Verify a1b2c3d4** pending'), [])
})

test('sha prefixes match the head, case-insensitively', () => {
  assert.equal(shaMatches('A1B2C3D4', HEAD), true)
  assert.equal(shaMatches('a1b2c3d5', HEAD), false)
  assert.equal(shaMatches(null, HEAD), false)
})

test('issue keys: only configured teams, deduplicated', () => {
  const text =
    'Fix it (ABC-12)\nLinear: [ABC-12](https://linear.app/x/issue/ABC-12/slug), ABC-7; SHA-256 and GO-0000 are not keys'
  assert.deepEqual(parseIssueKeys(text, ['ABC']), ['ABC-12', 'ABC-7'])
  assert.deepEqual(parseIssueKeys(text, []), [])
})

test('GitHub refs: bare, cross-repo and URL forms; closing keywords', () => {
  const self = { owner: 'me', repo: 'app', number: 9 }
  const refs = parseGithubRefs(
    'Stacked on #4. Closes #2\nCompanion: me/other#1 and https://github.com/me/app/issues/3 (#9 is this PR)',
    self,
  )
  assert.deepEqual(refs.map((r) => `${r.owner}/${r.repo}#${r.number}${r.closing ? '!' : ''}`).toSorted(), [
    'me/app#2!',
    'me/app#3',
    'me/app#4',
    'me/other#1',
  ])
})

test('GitHub refs: link text in HTML anchors, Markdown links and code spans is ignored', () => {
  const body =
    '<li><a href="https://redirect.github.com/acme/lib/pull/9081">#9081</a></li>\n[#2427](https://example.com/acme/x/pull/2427) `#55` and [see](https://github.com/me/app/pull/5)'
  assert.deepEqual(
    parseGithubRefs(body, { owner: 'me', repo: 'app', number: 1 }).map((r) => `${r.owner}/${r.repo}#${r.number}`),
    ['me/app#5'],
  )
})

test('pull URLs become lowercase PR keys', () => {
  assert.equal(prKeyFromUrl('https://github.com/Me/App/pull/12'), 'me/app#12')
  assert.equal(prKeyFromUrl('https://github.com/me/app/issues/12'), null)
})

test('Markdown link labels: backslash-escaped brackets are literal text', () => {
  const self = { owner: 'o', repo: 'r', number: 9 }
  assert.deepEqual(
    parseGithubRefs('[release #12 \\[details](https://example.com) and #3', self).map((r) => r.number),
    [3],
  )
  assert.deepEqual(
    parseGithubRefs('[a #12 \\](https://example.com) b](https://example.com) and #3', self).map((r) => r.number),
    [3],
  )
  // An escaped backslash leaves the bracket after it live.
  assert.deepEqual(
    parseGithubRefs('\\[#4 \\\\[#12](https://example.com) and #3', self).map((r) => r.number),
    [4, 3],
  )
})

test('reference parsing stays fast on adversarial bodies', () => {
  for (const body of ['['.repeat(50_000), '<a '.repeat(50_000), 'a/'.repeat(50_000) + '#1']) {
    const t = Date.now()
    parseGithubRefs(body, { owner: 'o', repo: 'r', number: 9 })
    assert.ok(Date.now() - t < 500, `took ${Date.now() - t} ms`)
  }
})

test('Markdown link labels are dropped however long they are', () => {
  const self = { owner: 'o', repo: 'r', number: 9 }
  assert.deepEqual(
    parseGithubRefs(`[#12 ${'x'.repeat(301)}](https://example.com) and #3`, self).map((r) => r.number),
    [3],
  )
  assert.deepEqual(
    parseGithubRefs('see [#12](https://github.com/o/r/issues/40) [a [#5](https://ex.com)', self).map((r) => r.number),
    [40],
  )
  assert.deepEqual(
    parseGithubRefs(`[#12 ${'x'.repeat(301)}](https://example.com/${'y'.repeat(5000)}) and #3`, self).map(
      (r) => r.number,
    ),
    [3],
  )
  const t = Date.now()
  parseGithubRefs('](http://x'.repeat(30_000), self)
  parseGithubRefs(`${'\\'.repeat(50_000)}[${'\\['.repeat(30_000)}](http://x)`, self)
  parseGithubRefs(`[a](http://${'y'.repeat(100_000)}`, self)
  assert.ok(Date.now() - t < 500)
})
