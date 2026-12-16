import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  isVerifierConfirmation,
  parseApprovalCarryovers,
  parseFindingMarker,
  parseGithubRefs,
  parseIssueKeys,
  parseVerdicts,
  prKeyFromUrl,
  shaMatches,
} from '../lib/parse.mjs'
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

const FULL = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
const BASE = '0123456789abcdef0123456789abcdef01234567'
const marker = (over = '') =>
  `<!-- verify:v1 verdict=FINDINGS head=${FULL} base=${BASE} blocking=2 nonblocking=3 outstanding=1 scope=delta reviewer=codex session=- waiting_on=findings,ci${over} -->`

test('verdicts: a verify:v1 marker on the next line adds head, counts and gates', () => {
  const body = `**Verify a1b2c3d4: FINDINGS** · Codex verifier\n${marker()}\n**2 blocking** · 3 nonblocking`
  assert.deepEqual(parseVerdicts(body), [
    {
      sha: 'a1b2c3d4',
      verdict: 'FINDINGS',
      label: 'Codex verifier',
      head: FULL,
      blocking: 2,
      nonblocking: 3,
      outstanding: 1,
      scope: 'delta',
      reviewer: 'codex',
      waitingOn: ['findings', 'ci'],
      tier: null,
    },
  ])
})

test('verdicts: waiting_on=none is an empty gate list; CRLF line ends work', () => {
  const body = `**Verify a1b2c3d4: CLEAN** · Claude Code verifier\r\n<!-- verify:v1 verdict=CLEAN head=${FULL} base=${BASE} blocking=0 nonblocking=1 outstanding=0 scope=full reviewer=claude-code session=abc waiting_on=none -->\r\n`
  const [v] = parseVerdicts(body)
  assert.equal(v.head, FULL)
  assert.deepEqual(v.waitingOn, [])
  assert.equal(v.blocking, 0)
})

test('verdicts: old and new formats in one body each parse on their own', () => {
  const body = `**Verify 0123456: CLEAN** · old-verifier\n\nlater:\n**Verify a1b2c3d4: FINDINGS** · new\n${marker()}`
  const [old, neu] = parseVerdicts(body)
  assert.deepEqual(old, { sha: '0123456', verdict: 'CLEAN', label: 'old-verifier' })
  assert.equal(neu.head, FULL)
})

test('verdicts: a malformed or mismatched marker is ignored and the verdict parses as before', () => {
  const plain = { sha: 'a1b2c3d4', verdict: 'FINDINGS', label: 'v' }
  const cases = [
    marker().replace(FULL, 'a1b2c3d4'), // head not a full sha
    marker().replace(FULL, BASE), // head names another commit
    marker().replace('verdict=FINDINGS', 'verdict=CLEAN'), // contradicts line 1
    marker().replace('blocking=2', 'blocking=two'),
    marker().replace('scope=delta', 'scope=partial'),
    marker(' waiting_on=ci'), // duplicate key
    marker().replace('findings,ci', 'findings,lunch'),
    marker().replace('findings,ci', 'none,ci'),
    marker().replace('verify:v1', 'verify:v2'),
    marker().replace(' -->', ''), // never closed
    marker().replace(`head=${FULL} `, ''), // no head
  ]
  for (const m of cases) assert.deepEqual(parseVerdicts(`**Verify a1b2c3d4: FINDINGS** · v\n${m}`), [plain], m)
  // The marker must be on the very next line.
  assert.deepEqual(parseVerdicts(`**Verify a1b2c3d4: FINDINGS** · v\n\n${marker()}`), [plain])
})

test('verdicts: tier is an optional last pair, and an unknown value drops only the tier', () => {
  const read = (over) => parseVerdicts(`**Verify a1b2c3d4: FINDINGS** · v\n${marker(over)}`)[0]
  const without = read('')
  assert.equal(without.tier, null)
  assert.deepEqual(read(' tier=low'), { ...without, tier: 'low' })
  assert.deepEqual(read(' tier=daniel'), { ...without, tier: 'daniel' })
  for (const bad of ['medium', 'LOW', 'low,daniel']) assert.deepEqual(read(` tier=${bad}`), without, bad)
})

test('verdicts: a marker missing optional keys leaves them null', () => {
  const [v] = parseVerdicts(`**Verify a1b2c3d4: CLEAN**\n<!-- verify:v1 head=${FULL} -->`)
  assert.deepEqual(
    [v.head, v.blocking, v.nonblocking, v.outstanding, v.scope, v.reviewer, v.waitingOn],
    [FULL, null, null, null, null, null, null],
  )
})

test('approval carry-over records: header plus marker, both shas checked', () => {
  const A = '0f0e0d0c0b0a09080706050403020100ffeeddcc'
  const rec = (a = A, h = FULL, arrow = '→') =>
    `**Approval carries over: \`${A.slice(0, 8)}\` ${arrow} \`${FULL.slice(0, 8)}\`** · Codex\n<!-- approval-carryover:v1 approved=${a} head=${h} -->\n\n- item`
  assert.deepEqual(parseApprovalCarryovers(rec()), [{ approved: A, head: FULL }])
  assert.deepEqual(parseApprovalCarryovers(rec(A, FULL, '->')), [{ approved: A, head: FULL }])
  assert.deepEqual(parseApprovalCarryovers(rec(A.toUpperCase())), [{ approved: A, head: FULL }])
  // A marker that disagrees with the header, is short, or is missing counts for nothing.
  assert.deepEqual(parseApprovalCarryovers(rec(A, BASE)), [])
  assert.deepEqual(parseApprovalCarryovers(rec(A.slice(0, 8))), [])
  assert.deepEqual(parseApprovalCarryovers(rec().replace(/\n<!--.*-->/, '')), [])
  assert.deepEqual(parseApprovalCarryovers('See **Approval carries over: `0f0e0d0c` → `a1b2c3d4`**'), [])
  assert.deepEqual(parseApprovalCarryovers(null), [])
})

test('markers: long malformed input parses quickly (no catastrophic backtracking)', () => {
  const junk = `${'a='.repeat(5000)} ${'b '.repeat(20000)}`
  const t = Date.now()
  parseVerdicts(`**Verify a1b2c3d4: CLEAN**\n<!-- verify:v1 ${junk}`)
  parseApprovalCarryovers(`**Approval carries over: \`0f0e0d0c\` → \`a1b2c3d4\`**\n<!-- approval-carryover:v1 ${junk}`)
  assert.ok(Date.now() - t < 500)
  // A pair without `=` makes the marker malformed.
  assert.deepEqual(parseVerdicts(`**Verify a1b2c3d4: CLEAN**\n<!-- verify:v1 head=${FULL} junk -->`), [
    { sha: 'a1b2c3d4', verdict: 'CLEAN', label: null },
  ])
})

test('verify-finding markers on inline findings', () => {
  const inline = (rest) =>
    `**[high] [blocking]** Breaks on empty input.\n<!-- verify-finding:v1 head=${HEAD} ${rest} -->\n\n**Fails when:** x.`
  assert.deepEqual(parseFindingMarker(inline('n=2 severity=high blocking=true reviewer=codex session=-')), {
    head: HEAD,
    n: 2,
    severity: 'high',
    blocking: true,
    reviewer: 'codex',
  })
  assert.equal(parseFindingMarker(inline('n=1 severity=low blocking=false')).blocking, false)
  assert.equal(parseFindingMarker(inline('n=1 severity=low blocking=false')).reviewer, null)
  for (const bad of [
    'n=x severity=low blocking=false',
    'n=1 severity=urgent blocking=false',
    'n=1 severity=low blocking=yes',
    'n=1 n=2 severity=low blocking=true',
    'severity=low blocking=true',
  ])
    assert.equal(parseFindingMarker(inline(bad)), null, bad)
  assert.equal(parseFindingMarker('<!-- verify-finding:v1 head=abc n=1 severity=low blocking=true -->'), null)
  assert.equal(parseFindingMarker('**[high] [blocking]** no marker'), null)
  assert.equal(parseFindingMarker(null), null)
})

test('a "Confirmed at" reply counts only with its verifier provenance line', () => {
  const sub = '<sub>Codex verifier · re-verify `a1b2c3d4` of finding 2</sub>'
  assert.equal(isVerifierConfirmation(`Confirmed at \`a1b2c3d4\`: the guard is in.\n\n${sub}`), true)
  assert.equal(isVerifierConfirmation('Confirmed at `a1b2c3d4`: looks fine.'), false)
  assert.equal(isVerifierConfirmation(`Fixed in \`a1b2c3d4\`.\n\n${sub}`), false)
  assert.equal(isVerifierConfirmation('Confirmed at `a1b2c3d4`.\n<sub>Claude Code implementer</sub>'), false)
  assert.equal(isVerifierConfirmation(undefined), false)
})
