// Text parsing: issue keys, GitHub references and verifier verdicts in PR and issue text.
// Everything here is pure, so the tests can cover it with synthetic text.

// A verifier verdict is a line that starts with `**Verify <sha>: CLEAN|FINDINGS**`, or the same
// as a Markdown heading (`# Verify <sha> … CLEAN`). An optional `· <label>` names the verifier.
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
    out.push({ sha: m[1].toLowerCase(), verdict, label })
  }
  return out
}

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
