// Text parsing: issue keys, GitHub references and verifier verdicts in PR and issue text.
// Everything here is pure, so the tests can cover it with synthetic text.

// A verifier verdict is a line that starts with `**Verify <sha>: CLEAN|FINDINGS**`, or the same
// as a Markdown heading (`# Verify <sha> … CLEAN`). An optional `· <label>` names the verifier.
// A `verify:v1` marker on the next line adds the full head sha, the finding counts and the gates
// left before merge; verdicts without one keep only sha, verdict and label.
const VERIFY = /^(?:\*\*|#{1,6}[ \t]+)Verify[ \t]+([0-9a-f]{7,40})\b([^\n]*)$/gim

export function parseVerdicts(text) {
  const out = []
  for (const m of String(text || '').matchAll(VERIFY)) {
    const rest = m[2]
    const verdict = /\bFINDINGS\b/.test(rest) ? 'FINDINGS' : /\bCLEAN\b/.test(rest) ? 'CLEAN' : null
    if (!verdict) continue
    const dot = rest.indexOf('·')
    let label =
      dot >= 0
        ? rest
            .slice(dot + 1)
            .replace(/\*+/g, '')
            .trim() || null
        : null
    // Some verdicts put a findings count after the dot instead of the verifier's name.
    if (label && (/^\d/.test(label) || /\bfindings?\b/i.test(label))) label = null
    const v = { sha: m[1].toLowerCase(), verdict, label }
    const marker = parseVerifyMarker(text, m.index + m[0].length, v)
    out.push(marker ? { ...v, ...marker } : v)
  }
  return out
}

// The `verify:v1` marker: an HTML comment on the line right after a verdict line, holding
// `key=value` pairs (see "Verifier evidence comments" in the shared PR guide). Verdicts written
// before the marker existed have none and parse as before. A marker that is malformed, names
// another commit or contradicts its verdict line is ignored as a whole, so the dashboard never
// shows counts it had to guess.
// The pattern only captures the text up to `-->`; markerPairs checks the pairs in code, which
// keeps matching linear (a repeated `key=value` group would backtrack exponentially).
const MARKER = /^\r?\n[ \t]*<!--[ \t]*verify:v1[ \t]([^\n>]*)-->[ \t]*(?:\r?\n|$)/
const PAIR = /^([a-z_]+)=(\S+)$/

// `key=value` pairs separated by spaces, as a Map; null when a pair is malformed or repeated.
function markerPairs(payload) {
  const parts = payload.trim().split(/[ \t]+/)
  const kv = new Map()
  for (const part of parts) {
    const m = PAIR.exec(part)
    if (!m || kv.has(m[1])) return null
    kv.set(m[1], m[2])
  }
  return kv
}
const GATES = new Set([
  'findings',
  'comments',
  'daniel-approval',
  'adr-approval',
  'ci',
  'conflict',
  'parent',
  'hold',
  'none',
])
const COUNT = /^\d{1,6}$/
const TIERS = new Set(['low', 'daniel'])

function parseVerifyMarker(text, end, v) {
  const m = MARKER.exec(String(text).slice(end, end + 1024))
  if (!m) return null
  const kv = markerPairs(m[1])
  if (!kv) return null
  const head = kv.get('head')?.toLowerCase()
  if (!head || !/^[0-9a-f]{40}$/.test(head) || !head.startsWith(v.sha)) return null
  if (kv.has('verdict') && kv.get('verdict') !== v.verdict) return null
  const counts = {}
  for (const key of ['blocking', 'nonblocking', 'outstanding']) {
    const n = kv.get(key)
    if (n !== undefined && !COUNT.test(n)) return null
    counts[key] = n === undefined ? null : Number(n)
  }
  const scope = kv.get('scope') ?? null
  if (scope !== null && scope !== 'full' && scope !== 'delta') return null
  let waitingOn = null
  if (kv.has('waiting_on')) {
    const gates = kv.get('waiting_on').split(',')
    if (gates.some((g) => !GATES.has(g))) return null
    if (gates.includes('none') && gates.length > 1) return null
    waitingOn = gates.filter((g) => g !== 'none')
  }
  // The risk tier is only shown, so an unknown value is dropped on its own: voiding the marker would
  // lose its gates and could move the PR to another bucket.
  const tier = TIERS.has(kv.get('tier')) ? kv.get('tier') : null
  return { head, ...counts, scope, reviewer: kv.get('reviewer') ?? null, waitingOn, tier }
}

// An approval carry-over record (see "When an approval carries over" in the shared PR guide):
// `**Approval carries over: `<short>` → `<short>`** · <agent>` with an `approval-carryover:v1`
// marker on the next line naming both full shas. Returns [{approved, head}]; a record whose
// marker is missing, malformed or disagrees with its header line is skipped.
const CARRYOVER =
  /^\*\*Approval carries over:[ \t]*`([0-9a-f]{7,40})`[ \t]*(?:→|->)[ \t]*`([0-9a-f]{7,40})`\*\*[^\n]*\r?\n[ \t]*<!--[ \t]*approval-carryover:v1[ \t]([^\n>]*)-->[ \t]*$/gim

const fullOf = (sha, short) => /^[0-9a-f]{40}$/.test(sha || '') && sha.startsWith(short.toLowerCase())

export function parseApprovalCarryovers(text) {
  const out = []
  for (const m of String(text || '').matchAll(CARRYOVER)) {
    const kv = markerPairs(m[3])
    const approved = kv?.get('approved')?.toLowerCase()
    const head = kv?.get('head')?.toLowerCase()
    if (!fullOf(approved, m[1]) || !fullOf(head, m[2])) continue
    out.push({ approved, head })
  }
  return out
}

// A verifier's inline finding carries a `verify-finding:v1` marker on its own line (see
// "Verifier evidence comments" in the shared PR guide). Returns {head, n, severity, blocking,
// reviewer}, or null when the comment has no marker or a malformed one.
const FINDING = /^[ \t]*<!--[ \t]*verify-finding:v1[ \t]([^\n>]*)-->[ \t]*$/m
const SEVERITIES = new Set(['critical', 'high', 'medium', 'low', 'nit'])

export function parseFindingMarker(text) {
  const m = FINDING.exec(String(text || ''))
  const kv = m && markerPairs(m[1])
  if (!kv) return null
  const head = kv.get('head')?.toLowerCase()
  const n = kv.get('n')
  const severity = kv.get('severity')
  const blocking = kv.get('blocking')
  if (!/^[0-9a-f]{40}$/.test(head || '') || !COUNT.test(n || '')) return null
  if (!SEVERITIES.has(severity) || (blocking !== 'true' && blocking !== 'false')) return null
  return { head, n: Number(n), severity, blocking: blocking === 'true', reviewer: kv.get('reviewer') ?? null }
}

// A verifier's "Confirmed at `<sha>`" reply settles a finding's thread only with its provenance
// line, `<sub>… verifier · re-verify `<sha>` of finding <n> …</sub>`.
export const isVerifierConfirmation = (text) =>
  /^Confirmed at `[0-9a-f]{7,40}`/.test(String(text || '').trimStart()) &&
  /<sub>[^<\n]*\bverifier\b[^<\n]*\bre-verify\b[^<\n]*<\/sub>/i.test(String(text))

// True when a (possibly abbreviated) sha names the given full head sha.
export const shaMatches = (sha, head) => Boolean(sha && head && head.toLowerCase().startsWith(sha.toLowerCase()))

// Linear-style keys (`ABC-123`) for the configured team keys only, so text such as
// `SHA-256` or another tracker's keys never counts.
export function parseIssueKeys(text, teams) {
  if (!teams?.length) return []
  const re = new RegExp(`\\b(${teams.map(escapeRe).join('|')})-(\\d+)\\b`, 'g')
  return [...new Set([...String(text || '').matchAll(re)].map((m) => `${m[1]}-${m[2]}`))]
}

// Links in rendered HTML (`<a href>…</a>`, as in Dependabot release notes) and the URL part of
// Markdown links point at other projects' numbers, so their text is dropped before matching
// bare `#n`. Full GitHub URLs in the text still count.
// HTML anchors (`<a ...>text</a>`) are cut out with indexOf, not a lazy regex, so the scan stays
// linear however many unclosed `<a` tags a body has.
function dropAnchors(text) {
  const lower = text.toLowerCase()
  let out = ''
  let from = 0
  for (let i = lower.indexOf('<a', from); i !== -1; i = lower.indexOf('<a', from)) {
    const next = lower[i + 2]
    if (next !== '>' && !/\s/.test(next || '')) {
      out += text.slice(from, i + 2)
      from = i + 2
      continue
    }
    const close = lower.indexOf('</a>', i)
    if (close === -1) break
    out += `${text.slice(from, i)} `
    from = close + 4
  }
  return out + text.slice(from)
}

// Markdown links: the label is dropped, and the URL kept only when it points at GitHub. One
// forward pass remembers the last `[` and `]`, and the end of the last URL scan: a URL runs to
// the first `)` or whitespace, so a later `](` before that point would stop at the same place
// and is skipped. A bracket after an odd run of backslashes is literal text, as in Markdown.
// Every character is visited a bounded number of times, whatever the input: a backslash run is
// counted back only from the one bracket that follows it.
function escapedAt(text, k) {
  let n = 0
  while (k - n - 1 >= 0 && text[k - n - 1] === '\\') n++
  return n % 2 === 1
}

function dropMarkdownLinks(text) {
  let out = ''
  let from = 0
  let scan = 0
  let open = -1
  let close = -1
  let urlEnd = -1
  for (let i = text.indexOf('](', 0); i !== -1; i = text.indexOf('](', i + 2)) {
    if (!/^https?:/.test(text.slice(i + 2, i + 8))) continue
    if (i < urlEnd) continue
    if (escapedAt(text, i)) continue // `\](` closes no label
    let j = i + 2
    while (j < text.length && text[j] !== ')' && !/\s/.test(text[j])) j++
    urlEnd = j
    if (text[j] !== ')') continue // not a link: whitespace or the end came first
    for (; scan < i; scan++) {
      if (text[scan] === '[' && !escapedAt(text, scan)) open = scan
      else if (text[scan] === ']' && !escapedAt(text, scan)) close = scan
    }
    if (open < from || close > open) continue // no `[` opens this label
    const url = text.slice(i + 2, j)
    out += `${text.slice(from, open)}${url.startsWith('https://github.com/') ? ` ${url} ` : ' '}`
    from = j + 1
  }
  return out + text.slice(from)
}

function stripLinkText(text) {
  return dropMarkdownLinks(dropAnchors(String(text || ''))).replace(/`[^`\n]*`/g, ' ')
}

const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)[\s:]*$/i

// GitHub references: `#12` (same repo), `owner/repo#12` and github.com issue or pull URLs.
// Returns [{owner, repo, number, closing}] without duplicates; refs to the PR itself are dropped.
export function parseGithubRefs(text, self) {
  const s = stripLinkText(text)
  const found = new Map()
  const add = (owner, repo, number, before) => {
    if (!owner || !repo || !number) return
    if (
      self &&
      owner.toLowerCase() === self.owner.toLowerCase() &&
      repo.toLowerCase() === self.repo.toLowerCase() &&
      number === self.number
    )
      return
    const key = `${owner}/${repo}#${number}`.toLowerCase()
    const closing = CLOSING.test(before.slice(-24))
    const prev = found.get(key)
    if (prev) prev.closing ||= closing
    else found.set(key, { owner, repo, number, closing })
  }
  for (const m of s.matchAll(/https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/(?:issues|pull)\/(\d+)/g))
    add(m[1], m[2], Number(m[3]), s.slice(0, m.index))
  const noUrls = s.replace(/https?:\/\/\S+/g, ' ')
  // `#12` or `owner/repo#12`, not after a word character, `/`, `#` or `&` (HTML entities). The
  // owner/repo part is read backwards from the `#` by hand, which keeps the scan linear.
  for (const m of noUrls.matchAll(/#(\d+)\b/g)) {
    let start = m.index
    while (start > 0 && /[\w./-]/.test(noUrls[start - 1])) start--
    const prefix = noUrls.slice(start, m.index)
    if (start > 0 && /[#&]/.test(noUrls[start - 1])) continue
    let owner = self?.owner,
      repo = self?.repo
    if (prefix) {
      const parts = prefix.split('/')
      if (parts.length !== 2 || !parts[0] || !parts[1]) continue
      ;[owner, repo] = parts
    }
    add(owner, repo, Number(m[1]), noUrls.slice(0, start))
  }
  return [...found.values()]
}

// `https://github.com/o/r/pull/12` -> "o/r#12" (lowercased), for matching attachment URLs.
export function prKeyFromUrl(url) {
  const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/.exec(String(url || ''))
  return m ? `${m[1]}/${m[2]}#${m[3]}`.toLowerCase() : null
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
