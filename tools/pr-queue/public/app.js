'use strict'
const $ = (id) => document.getElementById(id)
const SVGNS = 'http://www.w3.org/2000/svg'
const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v))
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid))
  return el
}
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(SVGNS, tag)
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v)
  for (const kid of kids.flat()) if (kid != null) el.append(kid instanceof Node ? kid : String(kid))
  return el
}
const link = (href, text, cls) =>
  href?.startsWith('https://')
    ? h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: cls }, text)
    : h('span', { class: cls }, text)

const BUCKET_COLOR = {
  needsYou: 'var(--you)',
  stalled: 'var(--stall)',
  needsFix: 'var(--fix)',
  needsReview: 'var(--review)',
  waiting: 'var(--wait)',
  snoozed: 'var(--snooze)',
}
const PRI_COLOR = { 1: 'var(--p1)', 2: 'var(--p2)', 3: 'var(--p3)', 4: 'var(--p4)' }
const SRC_COLOR = {
  claude: 'var(--claude)',
  codex: 'var(--codex)',
  verifier: 'var(--verifier)',
  unknown: 'var(--unknown)',
}
const EDGE_KINDS = {
  links: { label: 'issue → PR', color: 'var(--accent)' },
  stack: { label: 'stacked on', color: 'var(--fix)' },
  refs: { label: 'mentions PR', color: 'var(--muted)', dash: '4 3' },
  parent: { label: 'parent issue', color: 'var(--p4)' },
  blocks: { label: 'blocks', color: 'var(--bad)' },
  related: { label: 'related', color: 'var(--muted)', dash: '2 3' },
  worked: { label: 'session worked on', color: 'var(--claude)' },
  watches: { label: 'session watches', color: 'var(--codex)', dash: '4 3' },
  verified: { label: 'verified', color: 'var(--verifier)' },
  spawned: { label: 'spawned', color: 'var(--claude)', dash: '6 3' },
  forked: { label: 'forked', color: 'var(--claude)', dash: '1 3' },
}

const state = {
  data: null,
  sort: [
    { key: 'rank', dir: 1 },
    { key: 'created', dir: 1 },
  ],
  collapsed: new Set(['waiting', 'snoozed']),
  view: 'queue',
  selected: null,
  // Parent and related issue links pull in many issues that aren't on anyone's path; off until asked for.
  edgeOff: new Set(['parent', 'related']),
}

const COLUMNS = [
  { key: 'rank', label: 'Priority', get: (p) => rankOf(p) },
  { key: 'pr', label: 'Pull request', get: (p) => `${p.repo}#${String(p.number).padStart(6, '0')}` },
  { key: 'issue', label: 'Issue', get: (p) => p.links[0] || '~' },
  { key: 'blocks', label: 'Blocks', get: (p) => -(p.blocking?.downstream || 0) },
  { key: 'created', label: 'Age', get: (p) => p.createdAt },
  { key: 'author', label: 'Author', get: (p) => p.author.toLowerCase() },
  { key: 'review', label: 'Review at head', get: (p) => reviewScore(p) },
  { key: 'ci', label: 'CI', get: (p) => ({ failure: 0, pending: 1, none: 2, success: 3 })[p.ci.status] ?? 4 },
  { key: 'updated', label: 'Notes', get: (p) => p.updatedAt },
]
function reviewScore(p) {
  const r = p.review
  return r.approvedAtHead
    ? 0
    : r.verdictAtHead === 'CLEAN'
      ? 1
      : r.botReviewsAtHead.length
        ? 2
        : r.verdictAtHead === 'FINDINGS'
          ? 3
          : 4
}

function compare(a, b) {
  for (const { key, dir } of state.sort) {
    const col = COLUMNS.find((c) => c.key === key)
    const x = col.get(a),
      y = col.get(b)
    if (x < y) return -dir
    if (x > y) return dir
  }
  return String(a.createdAt).localeCompare(String(b.createdAt))
}

// The filters that judge a PR by itself: repo, author and drafts.
function prFiltersPass(p) {
  const author = $('fAuthor').value
  if (!repoShown(`${p.owner}/${p.repo}`)) return false
  if (author === 'bot' && !p.authorIsBot) return false
  if (author === 'own' && !p.own) return false
  if (author === 'other' && (p.own || p.authorIsBot)) return false
  if (!$('fDrafts').checked && p.isDraft) return false
  return true
}

function passes(p) {
  const text = $('fText').value.trim().toLowerCase()
  if (!prFiltersPass(p)) return false
  if (!prMilestones(p).some(msFilter.shown)) return false
  if (text && !`${p.title} ${p.repo}#${p.number} ${p.links.join(' ')}`.toLowerCase().includes(text)) return false
  return true
}

// Re-rendering replaces the headers, so put keyboard focus back on the one that had it.
function keepFocus(render) {
  const key = document.activeElement?.dataset?.focus
  render()
  if (key) document.querySelector(`[data-focus="${CSS.escape(key)}"]`)?.focus()
}

function age(iso) {
  const ms = Date.now() - Date.parse(iso)
  const d = Math.floor(ms / 86400000)
  return d >= 1 ? `${d}d` : `${Math.max(1, Math.floor(ms / 3600000))}h`
}

async function post(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-pr-queue': '1' },
    body: JSON.stringify(body || {}),
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

function reviewCell(p) {
  const r = p.review,
    out = []
  if (r.approvedAtHead)
    out.push(h('div', { class: 'v-CLEAN' }, r.approvalCarried ? 'you approved (carried over)' : 'you approved'))
  if (r.verdictAtHead)
    out.push(
      h(
        'div',
        { class: `v-${r.verdictAtHead}` },
        `Verify ${r.verdictAtHead.toLowerCase()}`,
        r.verdictLabels.length ? h('span', { class: 'sub' }, ` · ${r.verdictLabels.join(', ')}`) : null,
      ),
    )
  const d = r.verdictDetail
  if (d) {
    const counts = [
      d.blocking !== null ? `${d.blocking} blocking` : null,
      d.nonblocking !== null ? `${d.nonblocking} nonblocking` : null,
      d.outstanding ? `${d.outstanding} outstanding` : null,
      d.scope === 'delta' ? 'delta check' : null,
    ].filter(Boolean)
    if (counts.length) out.push(h('div', { class: 'sub' }, counts.join(' · ')))
    if (d.waitingOn?.length) out.push(h('div', { class: 'sub' }, `left: ${d.waitingOn.join(', ')}`))
  }
  if (r.tier) out.push(h('span', { class: 'pill' }, `tier: ${r.tier}`))
  const t = r.verifierThreads
  if (t) {
    const parts = [
      t.blockingOpen ? `${t.blockingOpen} blocking open` : null,
      t.blockingSettled ? `${t.blockingSettled} blocking settled` : null,
      t.nonblockingOpen ? `${t.nonblockingOpen} nonblocking open` : null,
    ].filter(Boolean)
    if (parts.length) out.push(h('div', { class: 'sub' }, `threads: ${parts.join(' · ')}`))
  }
  for (const b of r.botReviewsAtHead)
    out.push(
      h(
        'div',
        { class: 'sub' },
        b === 'coderabbitai'
          ? 'CodeRabbit reviewed'
          : b === 'copilot-pull-request-reviewer'
            ? 'Copilot reviewed'
            : `${b} reviewed`,
      ),
    )
  if (!out.length) out.push(h('span', { class: 'sub' }, r.staleVerdict ? 'stale verify' : 'none'))
  return out
}

function issueCell(p) {
  if (!p.links.length) return h('span', { class: 'sub' }, '—')
  return p.links.map((id) => {
    const i = state.data.snapshot.issues[id] || {}
    const label = i.kind === 'github' ? id.replace(/^[^/]+\//, '') : id
    return h(
      'div',
      {},
      link(i.url, label),
      i.milestone
        ? h(
            'span',
            {
              class: 'pill ms-pill',
              title: `${msKey(i)}${i.milestone.targetDate ? `, due ${i.milestone.targetDate}` : ''}`,
            },
            `◆ ${i.milestone.name}`,
          )
        : null,
      i.title ? h('div', { class: 'sub' }, i.title.slice(0, 60)) : null,
    )
  })
}

// Inherited priority (stacks and blocking issues) is on unless the toggle is off.
const inheritOn = () => $('fInherit').checked
const rankOf = (p) => (inheritOn() ? p.rank : (p.ownRank ?? p.rank))
const RANK_NAMES = { 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'Low', 5: 'None', 6: '—' }

function priorityCell(p) {
  const r = rankOf(p)
  const up = inheritOn() && p.inherited
  return h(
    'td',
    { class: `pri pri-${r}`, title: up ? `Inherited: ${p.inherited.steps.join(' → ')}` : null },
    RANK_NAMES[r],
    up ? h('div', { class: 'inherited' }, '↑ via ', h('b', {}, p.inherited.from)) : null,
    up ? h('div', { class: 'inherited' }, `own: ${p.ownPriority}`) : null,
  )
}

function blockingCell(p) {
  const b = p.blocking
  if (!b || !b.downstream) return h('span', { class: 'sub' }, '—')
  const shown = b.stacked.length + b.issues.length
  return [
    ...b.stacked.map((st) =>
      h(
        'div',
        { title: `${st.label} is stacked on this PR` },
        '⤴ ',
        st.label,
        h('span', { class: `sub pri-${rankNum(st.priority)}` }, ` ${st.priority}`),
      ),
    ),
    ...b.issues.map((i) =>
      h(
        'div',
        { title: `${i.via} (linked here) blocks ${i.label}` },
        '⛔ ',
        i.label,
        h('span', { class: `sub pri-${rankNum(i.priority)}` }, ` ${i.priority}`),
      ),
    ),
    b.downstream > shown ? h('div', { class: 'sub' }, `+${b.downstream - shown} more downstream`) : null,
  ]
}
const rankNum = (name) => Object.keys(RANK_NAMES).find((k) => RANK_NAMES[k] === name) || 6

function row(p) {
  const snoozable = p.bucket === 'needsYou' || p.bucket === 'stalled' || p.bucket === 'snoozed'
  const snooze = snoozable
    ? h(
        'button',
        {
          type: 'button',
          title: p.bucket === 'snoozed' ? 'Show it again' : 'Hide until the PR gets a new commit',
          onclick: () =>
            act(p.bucket === 'snoozed' ? 'Unsnooze' : 'Snooze', () =>
              post('/api/snooze', { key: p.key, headSha: p.bucket === 'snoozed' ? null : p.headSha }),
            ),
        },
        p.bucket === 'snoozed' ? 'Unsnooze' : 'Snooze',
      )
    : null
  return h(
    'tr',
    {},
    priorityCell(p),
    h('td', {}, link(p.url, `${p.repo}#${p.number}`), ' ', h('span', { class: 'title' }, p.title)),
    h('td', {}, issueCell(p)),
    h('td', { class: 'blk' }, blockingCell(p)),
    h('td', { title: p.createdAt }, age(p.createdAt)),
    h('td', {}, p.authorIsBot ? 'agent bot' : p.own ? 'you' : p.author),
    h('td', {}, reviewCell(p)),
    h(
      'td',
      { class: `ci-${p.ci.status}`, title: p.ci.failing.join(', ') },
      p.isDraft && p.ci.status === 'failure' ? h('span', { class: 'sub' }, 'draft') : p.ci.status,
    ),
    h(
      'td',
      {},
      h('div', {}, p.reasons.join('; ')),
      p.badges.map((b) => h('span', { class: 'pill' }, b)),
      snooze,
    ),
  )
}

function renderQueue() {
  const snap = state.data.snapshot
  const view = $('queueView')
  view.replaceChildren()
  const byKey = new Map(snap.prs.map((p) => [p.key, p]))
  for (const b of snap.bucketTitles) {
    const rows = snap.buckets[b.id]
      .map((k) => byKey.get(k))
      .filter(passes)
      .toSorted(compare)
    if (b.id === 'snoozed' && !rows.length) continue
    const collapsed = state.collapsed.has(b.id)
    const head = h(
      'tr',
      {},
      COLUMNS.map((c) => {
        const i = state.sort.findIndex((x) => x.key === c.key)
        const mark = i < 0 ? '' : `${state.sort[i].dir > 0 ? '▲' : '▼'}${state.sort.length > 1 ? i + 1 : ''}`
        return h(
          'th',
          {
            scope: 'col',
            class: 'sortable',
            'aria-sort': i === 0 ? (state.sort[0].dir > 0 ? 'ascending' : 'descending') : null,
          },
          h(
            'button',
            {
              type: 'button',
              class: 'hd',
              'data-focus': `sort:${b.id}:${c.key}`,
              title: 'Sort by this column; shift-click adds a tie-breaker',
              onclick: (e) => sortBy(c.key, e.shiftKey),
            },
            c.label,
            ' ',
            h('span', { class: 'ord' }, mark),
          ),
        )
      }),
    )
    const body = rows.length
      ? h('tbody', {}, rows.map(row))
      : h('tbody', {}, h('tr', {}, h('td', { colspan: COLUMNS.length, class: 'empty' }, 'Nothing here.')))
    view.append(
      h(
        'section',
        { class: collapsed ? 'collapsed' : '' },
        h(
          'h2',
          {},
          h(
            'button',
            {
              type: 'button',
              class: 'hd',
              'aria-expanded': String(!collapsed),
              'data-focus': `bucket:${b.id}`,
              onclick: () => {
                toggle(state.collapsed, b.id)
                keepFocus(renderQueue)
              },
            },
            h('span', { class: 'dot', style: `background:${BUCKET_COLOR[b.id]}` }),
            `${b.title} (${rows.length})`,
            h('span', { class: 'sub', 'aria-hidden': 'true' }, collapsed ? '▸' : '▾'),
          ),
          b.hint ? h('span', { class: 'sub hint' }, b.hint) : null,
        ),
        h('div', { class: 'wrap' }, h('table', {}, h('thead', {}, head), body)),
      ),
    )
  }
}

function sortBy(key, add) {
  const i = state.sort.findIndex((x) => x.key === key)
  if (add) {
    if (i >= 0) state.sort[i].dir *= -1
    else state.sort.push({ key, dir: 1 })
  } else if (i === 0) state.sort[0].dir *= -1
  else state.sort = [{ key, dir: 1 }]
  keepFocus(renderQueue)
}

// ---------- graph ----------
// Layout: issues on the left, agent sessions on the right, and pull requests in the middle as
// stack "towers" (a stack's PRs one under another, branches indented) packed into columns and
// grouped into bands by queue section. Side nodes sit level with the PRs they connect to.
const SIDE_W = 230,
  PR_W = 215,
  NODE_H = 22,
  GAP = 6,
  COL_GAP = 18,
  LANE_GAP = 90,
  BAND_GAP = 34,
  TOP = 40,
  LEFT = 24,
  INDENT = 12
const BAND_ORDER = ['needsYou', 'stalled', 'needsFix', 'needsReview', 'waiting', 'snoozed']

function graphSubset() {
  const g = state.data.snapshot.graph
  const prs = new Map(state.data.snapshot.prs.map((p) => [`pr:${p.key}`, p]))
  let nodes = g.nodes.filter(
    (n) => (n.type !== 'pr' || passes(prs.get(n.id))) && ($('gArchived').checked || !n.archived),
  )
  let ids = new Set(nodes.map((n) => n.id))
  let edges = g.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && !state.edgeOff.has(e.kind))
  if ($('gYou').checked) {
    const keep = new Set(nodes.filter((n) => n.type === 'pr' && n.bucket === 'needsYou').map((n) => n.id))
    for (let hop = 0; hop < 2; hop++)
      for (const e of edges)
        if (keep.has(e.from) || keep.has(e.to)) {
          keep.add(e.from)
          keep.add(e.to)
        }
    nodes = nodes.filter((n) => keep.has(n.id))
    ids = new Set(nodes.map((n) => n.id))
    edges = edges.filter((e) => ids.has(e.from) && ids.has(e.to))
  }
  // Drop issues and sessions left with no edges.
  const touched = new Set(edges.flatMap((e) => [e.from, e.to]))
  nodes = nodes.filter((n) => n.type === 'pr' || touched.has(n.id))
  return { nodes, edges }
}

function layout(nodes, edges) {
  const snap = state.data.snapshot
  const prsByKey = new Map(snap.prs.map((p) => [`pr:${p.key}`, p]))
  const byLane = { issue: [], pr: [], session: [] }
  for (const n of nodes) byLane[n.type].push(n)
  const nbrs = new Map()
  for (const e of edges) {
    ;(nbrs.get(e.from) || nbrs.set(e.from, []).get(e.from)).push(e.to)
    ;(nbrs.get(e.to) || nbrs.set(e.to, []).get(e.to)).push(e.from)
  }

  // Stack towers come from all stack edges between visible PRs, even when that edge kind is hidden.
  const visible = new Set(byLane.pr.map((n) => n.id))
  const children = new Map(),
    hasParent = new Set()
  for (const e of snap.graph.edges)
    if (e.kind === 'stack' && visible.has(e.from) && visible.has(e.to)) {
      ;(children.get(e.from) || children.set(e.from, []).get(e.from)).push(e.to)
      hasParent.add(e.to)
    }
  const nodeById = new Map(nodes.map((n) => [n.id, n]))
  const created = (id) => String(prsByKey.get(id)?.createdAt || '')
  const towers = []
  const placed = new Set()
  for (const root of byLane.pr
    .filter((n) => !hasParent.has(n.id))
    .map((n) => n.id)
    .toSorted((a, b) => created(a).localeCompare(created(b)))) {
    const members = []
    const walk = (id, depth) => {
      if (placed.has(id)) return
      placed.add(id)
      members.push({ id, depth: Math.min(depth, 3) })
      for (const c of (children.get(id) || []).toSorted((a, b) => created(a).localeCompare(created(b))))
        walk(c, depth + 1)
    }
    walk(root, 0)
    towers.push(members)
  }
  for (const n of byLane.pr) if (!placed.has(n.id)) towers.push([{ id: n.id, depth: 0 }]) // cycles, just in case
  const bandOf = (t) => Math.min(...t.map((m) => BAND_ORDER.indexOf(nodeById.get(m.id).bucket)))
  const towerRank = (t) => Math.min(...t.map((m) => nodeById.get(m.id).rank ?? 6))
  const oldest = (t) => t.map((m) => created(m.id)).toSorted()[0]
  towers.sort((a, b) => bandOf(a) - bandOf(b) || towerRank(a) - towerRank(b) || oldest(a).localeCompare(oldest(b)))

  const avail = Math.max(700, ($('graphBox').clientWidth || 1200) - 4)
  const cols = Math.max(
    1,
    Math.min(6, Math.floor((avail - 2 * LEFT - 2 * (SIDE_W + LANE_GAP) + COL_GAP) / (PR_W + COL_GAP))),
  )
  const midX = LEFT + SIDE_W + LANE_GAP
  const sessionX = midX + cols * (PR_W + COL_GAP) - COL_GAP + LANE_GAP
  const xy = new Map()
  const bands = []
  let y = TOP
  for (let b = 0; b < BAND_ORDER.length; b++) {
    const inBand = towers.filter((t) => bandOf(t) === b)
    if (!inBand.length) continue
    bands.push({ id: BAND_ORDER[b], y, count: inBand.reduce((n, t) => n + t.length, 0) })
    y += 18
    const heights = Array(cols).fill(y)
    for (const t of inBand) {
      const c = heights.indexOf(Math.min(...heights))
      t.forEach((m, i) =>
        xy.set(m.id, {
          x: midX + c * (PR_W + COL_GAP) + m.depth * INDENT,
          y: heights[c] + i * (NODE_H + GAP),
          w: PR_W - m.depth * INDENT,
          lane: 1,
          col: c,
        }),
      )
      heights[c] += t.length * (NODE_H + GAP) + 8
    }
    y = Math.max(...heights) + BAND_GAP
  }

  // Side lanes: each node wants the mean height of its neighbors already placed; then nodes are
  // spread down in that order so none overlap.
  const placeSide = (lane, x) => {
    const want = new Map()
    for (let pass = 0; pass < 3; pass++)
      for (const n of byLane[lane]) {
        const ys = (nbrs.get(n.id) || []).map((m) => xy.get(m)?.y ?? want.get(m)).filter((v) => v != null)
        if (ys.length) want.set(n.id, ys.reduce((a, b) => a + b, 0) / ys.length)
      }
    const sorted = byLane[lane].toSorted((a, b) => (want.get(a.id) ?? 1e9) - (want.get(b.id) ?? 1e9))
    let next = TOP + 18
    for (const n of sorted) {
      const yy = Math.max(next, want.get(n.id) ?? next)
      xy.set(n.id, { x, y: yy, w: SIDE_W, lane: lane === 'issue' ? 0 : 2 })
      next = yy + NODE_H + GAP
    }
    return next
  }
  const issuesBottom = placeSide('issue', LEFT)
  const sessionsBottom = placeSide('session', sessionX)
  return {
    xy,
    bands,
    midX,
    sessionX,
    height: Math.max(y, issuesBottom, sessionsBottom) + 20,
    width: sessionX + SIDE_W + LEFT,
    nbrs,
  }
}

function renderGraph() {
  const { nodes, edges } = graphSubset()
  const { xy, height, width, nbrs, bands, midX, sessionX } = layout(nodes, edges)
  const svg = s('svg', {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': 'Graph of issues, pull requests and agent sessions',
  })
  ;[
    ['Issues', LEFT],
    ['Pull requests (stacks top to bottom)', midX],
    ['Agent sessions', sessionX],
  ].forEach(([t, x]) => svg.append(s('text', { x, y: 20, class: 'lane-title' }, t)))
  const titles = Object.fromEntries(state.data.snapshot.bucketTitles.map((b) => [b.id, b.title]))
  for (const b of bands)
    svg.append(
      s(
        'text',
        { x: midX, y: b.y + 11, class: 'band-title', style: `fill:${BUCKET_COLOR[b.id]}` },
        `${titles[b.id]} (${b.count})`,
      ),
    )
  const focus =
    state.selected && xy.has(state.selected) ? new Set([state.selected, ...(nbrs.get(state.selected) || [])]) : null
  const gEdges = s('g', {})
  for (const e of edges) {
    const a = xy.get(e.from),
      b = xy.get(e.to)
    if (!a || !b) continue
    let d
    const mid = (p) => p.y + NODE_H / 2
    if (e.kind === 'stack' && a.lane === 1 && b.lane === 1 && a.col === b.col && b.y > a.y) {
      // Within a tower: a tree connector from the parent's left edge down to the child.
      d = `M${a.x + 6},${a.y + NODE_H} V${mid(b)} H${b.x}`
    } else if (a.lane === b.lane && a.lane !== 1) {
      const x = a.lane === 0 ? a.x : a.x + a.w
      const bulge = (a.lane === 0 ? -1 : 1) * Math.min(70, 16 + Math.abs(b.y - a.y) / 6)
      d = `M${x},${mid(a)} C${x + bulge},${mid(a)} ${x + bulge},${mid(b)} ${x},${mid(b)}`
    } else {
      // Left node's right edge to right node's left edge (PR to PR across columns included).
      const [l, r] = a.x <= b.x ? [a, b] : [b, a]
      const x1 = l.x + l.w,
        x2 = r.x
      const bend = Math.max(30, (x2 - x1) / 2)
      d =
        x2 > x1
          ? `M${x1},${mid(l)} C${x1 + bend},${mid(l)} ${x2 - bend},${mid(r)} ${x2},${mid(r)}`
          : `M${l.x + l.w},${mid(l)} C${l.x + l.w + 40},${mid(l)} ${r.x + r.w + 40},${mid(r)} ${r.x + r.w},${mid(r)}`
    }
    const k = EDGE_KINDS[e.kind] || { color: 'var(--muted)' }
    const dim = focus && !(e.from === state.selected || e.to === state.selected)
    gEdges.append(
      s(
        'path',
        { d, class: `edge${dim ? ' dim' : ''}`, stroke: k.color, 'stroke-dasharray': k.dash || null },
        s('title', {}, `${k.label || e.kind}`),
      ),
    )
  }
  svg.append(gEdges)
  for (const n of nodes) {
    const p = xy.get(n.id)
    const color =
      n.type === 'pr'
        ? BUCKET_COLOR[n.bucket]
        : n.type === 'issue'
          ? PRI_COLOR[n.priority] || 'var(--p5)'
          : SRC_COLOR[n.source] || 'var(--unknown)'
    const label =
      n.type === 'pr'
        ? `${shortPr(n.label)} ${n.title || ''}`
        : n.type === 'issue'
          ? `${n.label}  ${n.title || ''}`
          : n.label
    const dim = focus && !focus.has(n.id)
    const g = s(
      'g',
      {
        class: `node${dim ? ' dim' : ''}${state.selected === n.id ? ' sel' : ''}`,
        transform: `translate(${p.x},${p.y})`,
        tabindex: 0,
      },
      s('title', {}, [n.label, n.title].filter(Boolean).join(' — ')),
      s('rect', {
        width: p.w,
        height: NODE_H,
        rx: n.type === 'session' ? 11 : 4,
        stroke: color,
        opacity: n.archived ? 0.5 : 1,
      }),
      s('rect', { width: 5, height: NODE_H, rx: 2, fill: color, stroke: 'none' }),
      s('text', { x: 10, y: 15 }, truncate(label, Math.floor((p.w - 14) / 6.6))),
    )
    const select = () => {
      state.selected = state.selected === n.id ? null : n.id
      renderGraph()
    }
    g.addEventListener('click', select)
    g.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault()
        select()
      }
    })
    svg.append(g)
  }
  $('graphBox').replaceChildren(svg)
  renderDetails(nodes, edges)
}

// "some-long-repo#301" -> "slr#301"; one-word repo names stay as they are.
function shortPr(label) {
  const [repo, num] = label.split('#')
  const parts = repo.split(/[-_.]/).filter(Boolean)
  return `${
    parts.length > 1
      ? parts
          .map((w) => w[0])
          .join('')
          .toLowerCase()
      : repo
  }#${num}`
}

function truncate(t, n) {
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

function renderDetails(nodes, edges) {
  const box = $('details')
  const n = nodes.find((x) => x.id === state.selected)
  if (!n) {
    box.replaceChildren(
      h(
        'span',
        { class: 'sub' },
        `${nodes.length} nodes, ${edges.length} edges. Click a node to focus its connections.`,
      ),
    )
    return
  }
  const byId = new Map(nodes.map((x) => [x.id, x]))
  const conns = edges
    .filter((e) => e.from === n.id || e.to === n.id)
    .map((e) => {
      const other = byId.get(e.from === n.id ? e.to : e.from)
      return h(
        'li',
        {},
        h('span', { class: 'sub' }, `${EDGE_KINDS[e.kind]?.label || e.kind}: `),
        other?.url ? link(other.url, other.label) : other?.label || '?',
      )
    })
  const pr = n.type === 'pr' ? state.data.snapshot.prs.find((p) => `pr:${p.key}` === n.id) : null
  box.replaceChildren(
    ...[
      h('h3', {}, n.url ? link(n.url, n.label) : n.label),
      n.title ? h('div', {}, n.title) : null,
      pr ? h('div', { class: 'sub' }, `${pr.reasons.join('; ')} · ${pr.priority} · ${age(pr.createdAt)}`) : null,
      pr?.inherited
        ? h(
            'div',
            {},
            h('b', {}, `${pr.priority} inherited: `),
            pr.inherited.steps.join(' → '),
            h('span', { class: 'sub' }, ` (own: ${pr.ownPriority})`),
          )
        : null,
      pr?.blocking?.downstream
        ? h(
            'div',
            { class: 'sub' },
            `Blocks ${[...pr.blocking.stacked.map((x) => x.label), ...pr.blocking.issues.map((x) => x.label)].join(', ')}${pr.blocking.downstream > pr.blocking.stacked.length + pr.blocking.issues.length ? ` and ${pr.blocking.downstream - pr.blocking.stacked.length - pr.blocking.issues.length} more downstream` : ''}`,
          )
        : null,
      n.type === 'session'
        ? h(
            'div',
            { class: 'sub' },
            `${n.source}${n.status ? ` · ${n.status}` : ''}${n.archived ? ' · archived' : ''}`,
            n.sessionId ? h('div', {}, n.sessionId) : null,
          )
        : null,
      n.needsAction ? h('div', {}, `Needs: ${n.needsAction}`) : null,
      h('ul', {}, conns),
    ].filter(Boolean),
  )
}

function renderLegend() {
  $('legend').replaceChildren(
    ...Object.entries(EDGE_KINDS).map(([k, v]) =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(!state.edgeOff.has(k)),
          style: `border-color:${state.edgeOff.has(k) ? 'var(--line)' : v.color}`,
          onclick: () => {
            toggle(state.edgeOff, k)
            renderLegend()
            renderGraph()
          },
        },
        v.label,
      ),
    ),
  )
}

// ---------- shell ----------
// Errors of this page's own requests come first, then the server's refresh error and warnings.
function renderNotices() {
  const d = state.data
  const notices = []
  if (state.loadError)
    notices.push(
      h(
        'div',
        { class: 'notice bad' },
        `Couldn't load the queue: ${state.loadError}.${d ? ' Showing the last data received.' : ''}`,
      ),
    )
  if (state.actionError)
    notices.push(
      h(
        'div',
        { class: 'notice bad' },
        state.actionError,
        ' ',
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              state.actionError = null
              renderNotices()
            },
          },
          'Dismiss',
        ),
      ),
    )
  if (d?.lastError)
    notices.push(
      h(
        'div',
        { class: 'notice bad' },
        `Refresh failed: ${d.lastError}. Showing data from ${d.lastSuccessAt ? new Date(d.lastSuccessAt).toLocaleString() : 'never'}.`,
      ),
    )
  for (const w of d?.snapshot?.warnings || []) notices.push(h('div', { class: 'notice' }, w))
  $('notices').replaceChildren(...notices)
}

// A button's request: a failure stays on the page until dismissed or the next action succeeds.
async function act(what, request) {
  try {
    await request()
    state.actionError = null
  } catch (e) {
    state.actionError = `${what} failed: ${e.message}`
  }
  renderNotices()
  void load() // load() catches and shows its own errors
}

function renderAll() {
  renderNotices()
  const d = state.data
  if (!d) return
  if (!d.snapshot) {
    $('queueView').replaceChildren(h('p', { class: 'empty' }, d.refreshing ? 'Loading…' : 'No data yet.'))
    return
  }
  const snap = d.snapshot
  const elapsed =
    d.refreshing && d.refreshStartedAt ? ` ${Math.round((Date.now() - Date.parse(d.refreshStartedAt)) / 1000)}s` : ''
  $('updated').textContent =
    `${d.refreshing ? `refreshing${elapsed}… ` : ''}updated ${new Date(snap.generatedAt).toLocaleTimeString()}`
  $('counts').replaceChildren(
    ...snap.bucketTitles
      .filter((b) => b.id !== 'snoozed' || snap.buckets.snoozed.length)
      .map((b) =>
        h(
          'span',
          {},
          h('span', { class: 'dot', style: `background:${BUCKET_COLOR[b.id]}` }),
          ' ',
          b.title,
          ' ',
          h('b', {}, snap.buckets[b.id].length),
        ),
      ),
  )
  repoFilter.render()
  msFilter.render()
  renderView()
}

// ---------- multi-select filters ----------
// An empty selection means everything, so values that appear later show up by default.
function multiSelect({ prefix, storageKey, items, display = (v) => v }) {
  let sel = new Set()
  try {
    sel = new Set(JSON.parse(localStorage.getItem(storageKey) || '[]'))
  } catch {
    /* no storage */
  }
  let none = false,
    sig = null
  const menu = $(`${prefix}Menu`)
  const api = {
    shown: (v) => !none && (sel.size === 0 || sel.has(v)),
    restricted: () => none || sel.size > 0,
    set(next, isNone = false) {
      none = isNone
      // Every value ticked is the same as "All".
      sel = !isNone && items().every(([v]) => next.has(v)) ? new Set() : next
      try {
        localStorage.setItem(storageKey, JSON.stringify([...sel]))
      } catch {
        /* no storage */
      }
      api.render(true)
      renderView()
    },
    render(force) {
      const all = items()
      const s2 = JSON.stringify(all) + [...sel].join() + none
      if (!force && s2 === sig) return // keep an open menu stable between polls
      sig = s2
      const shown = all.filter(([v]) => api.shown(v))
      $(`${prefix}Label`).textContent = none
        ? 'None'
        : shown.length === all.length
          ? 'All'
          : shown.length === 1
            ? display(shown[0][0])
            : `${shown.length} of ${all.length}`
      $(`${prefix}List`).replaceChildren(
        ...all.map(([v, n]) => {
          const id = `${prefix}-${v.replace(/[^\w-]/g, '_')}`
          return h(
            'div',
            { class: 'ms-row' },
            h(
              'label',
              { for: id, title: v },
              h('input', {
                type: 'checkbox',
                id,
                checked: api.shown(v),
                onchange: (e) => {
                  const next = new Set(none ? [] : sel.size ? sel : all.map(([x]) => x))
                  if (e.target.checked) next.add(v)
                  else next.delete(v)
                  api.set(next.size ? next : new Set(), !next.size)
                },
              }),
              display(v),
              h('span', { class: 'n' }, n),
            ),
            h(
              'button',
              { type: 'button', title: `Show only ${display(v)}`, onclick: () => api.set(new Set([v])) },
              'only',
            ),
          )
        }),
      )
    },
  }
  $(`${prefix}All`).addEventListener('click', () => api.set(new Set()))
  $(`${prefix}None`).addEventListener('click', () => api.set(new Set(), true))
  document.addEventListener('click', (e) => {
    if (!menu.contains(e.target)) menu.open = false
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') menu.open = false
  })
  return api
}

// Repos: your own show by name; others (such as a fork's upstream) keep their owner.
const repoFilter = multiSelect({
  prefix: 'fRepo',
  storageKey: 'pr-queue.repos',
  items: () => {
    const counts = new Map()
    for (const p of state.data?.snapshot?.prs || [])
      counts.set(`${p.owner}/${p.repo}`, (counts.get(`${p.owner}/${p.repo}`) || 0) + 1)
    return [...counts].toSorted((a, b) => a[0].localeCompare(b[0]))
  },
  display: (r) => {
    const own = `${state.data?.snapshot?.login || ''}/`.toLowerCase()
    return r.toLowerCase().startsWith(own) ? r.slice(own.length) : r
  },
})
const repoShown = (r) => repoFilter.shown(r)

// Milestones: "Project › Milestone", plus one entry for work with no milestone.
const NO_MS = 'No milestone'
const msKey = (i) => (i?.milestone ? `${i.project || 'No project'} › ${i.milestone.name}` : NO_MS)
function prMilestones(p) {
  const issues = state.data.snapshot.issues
  const keys = [
    ...new Set(
      p.links
        .map((id) => issues[id])
        .filter((i) => i?.milestone)
        .map(msKey),
    ),
  ]
  return keys.length ? keys : [NO_MS]
}
const msFilter = multiSelect({
  prefix: 'fMs',
  storageKey: 'pr-queue.milestones',
  items: () => {
    const snap = state.data?.snapshot
    const meta = new Map()
    const add = (i, open) => {
      const k = msKey(i)
      const m = meta.get(k) || {
        n: 0,
        project: i.project || '\uffff',
        order: i.milestone?.sortOrder ?? 1e9,
        due: i.milestone?.targetDate || '9999',
      }
      if (open) m.n++
      meta.set(k, m)
    }
    // The count is open tasks. Issues that PRs link to add their milestones too (a completed
    // issue's, say), so every milestone a PR can be filtered by is offered, without adding to it.
    for (const t of snap?.tasks || []) add(t, true)
    for (const i of Object.values(snap?.issues || {})) add(i, false)
    if (!meta.has(NO_MS)) meta.set(NO_MS, { n: 0, project: '\uffff', order: 1e9, due: '9999' })
    const rank = (k) => (k === NO_MS ? 1 : 0)
    return [...meta]
      .toSorted(
        (a, b) =>
          rank(a[0]) - rank(b[0]) ||
          a[1].project.localeCompare(b[1].project) ||
          a[1].order - b[1].order ||
          a[1].due.localeCompare(b[1].due),
      )
      .map(([k, m]) => [k, m.n])
  },
})

async function load() {
  try {
    const res = await fetch('/api/queue')
    // A failed request keeps the last good snapshot on the page.
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`.trim())
    state.data = await res.json()
    state.loadError = null
    renderAll()
    // Check back soon while a refresh runs, instead of waiting for the next 30-second poll.
    clearTimeout(load.soon)
    if (state.data.refreshing) load.soon = setTimeout(load, 3000)
  } catch (e) {
    state.loadError = e.message
    renderNotices()
  }
}

function setView(v) {
  state.view = v
  $('tabQueue').setAttribute('aria-pressed', String(v === 'queue'))
  $('tabGraph').setAttribute('aria-pressed', String(v === 'graph'))
  $('tabMilestones').setAttribute('aria-pressed', String(v === 'milestones'))
  $('queueView').style.display = v === 'queue' ? '' : 'none'
  $('graphView').style.display = v === 'graph' ? 'block' : 'none'
  $('milestoneView').style.display = v === 'milestones' ? 'block' : 'none'
  renderView()
}

function renderView() {
  if (!state.data?.snapshot) return
  if (state.view === 'queue') renderQueue()
  else if (state.view === 'graph') renderGraph()
  else renderMilestones()
}

// ---------- milestones ----------
const STATE_ORDER = { started: 0, unstarted: 1, triage: 2, backlog: 3 }
state.msCollapsed = new Set() // groups toggled away from their default

const taskPri = (t) => (t.priority >= 1 && t.priority <= 4 ? t.priority : 5)

function renderMilestones() {
  const snap = state.data.snapshot
  const prs = new Map(snap.prs.map((p) => [p.key, p]))
  const text = $('fText').value.trim().toLowerCase()
  // The repo, author and drafts filters reach a task through its open PRs: a task shows only the
  // PRs that pass them, and is hidden when it has PRs and none pass. A task with no PRs shows
  // only while the repo and author filters are unrestricted.
  const prFiltered = repoFilter.restricted() || $('fAuthor').value !== ''
  const shownPrs = new Map()
  const tasks = (snap.tasks || []).filter((t) => {
    if (!$('mBacklog').checked && (t.stateType === 'backlog' || t.stateType === 'triage')) return false
    const linked = t.prs.filter((k) => prs.has(k))
    const shown = linked.filter((k) => prFiltersPass(prs.get(k)))
    shownPrs.set(t.id, shown)
    if (linked.length ? !shown.length : prFiltered) return false
    if ($('mWithPrs').checked && !shown.length) return false
    if (text && !`${t.id} ${t.title}`.toLowerCase().includes(text)) return false
    if (!msFilter.shown(msKey(t))) return false
    return true
  })
  const groups = new Map()
  for (const t of tasks) {
    const k = `${t.project || '\uffff'}|${t.milestone?.name || '\uffff'}`
    if (!groups.has(k)) groups.set(k, { project: t.project, milestone: t.milestone, tasks: [] })
    groups.get(k).tasks.push(t)
  }
  const ordered = [...groups.values()].toSorted(
    (a, b) =>
      (a.project || '\uffff').localeCompare(b.project || '\uffff') ||
      (a.milestone ? 0 : 1) - (b.milestone ? 0 : 1) ||
      (a.milestone?.sortOrder ?? 1e9) - (b.milestone?.sortOrder ?? 1e9) ||
      String(a.milestone?.targetDate || '9999').localeCompare(String(b.milestone?.targetDate || '9999')),
  )
  const list = $('milestoneList')
  if (!ordered.length) {
    list.replaceChildren(h('p', { class: 'empty' }, 'No tasks match.'))
    return
  }
  list.replaceChildren(
    ...ordered.map((g) => {
      const id = `${g.project}|${g.milestone?.name}`
      // "No milestone" groups start collapsed (they are long); a click flips either default.
      const collapsed = state.msCollapsed.has(id) !== !g.milestone
      const rows = g.tasks.toSorted(
        (a, b) =>
          taskPri(a) - taskPri(b) ||
          (STATE_ORDER[a.stateType] ?? 9) - (STATE_ORDER[b.stateType] ?? 9) ||
          a.id.localeCompare(b.id, undefined, { numeric: true }),
      )
      const needYou = rows.reduce(
        (n, t) => n + shownPrs.get(t.id).filter((k) => prs.get(k).bucket === 'needsYou').length,
        0,
      )
      const started = rows.filter((t) => t.stateType === 'started').length
      const noPri = rows.filter((t) => taskPri(t) === 5).length
      return h(
        'section',
        { class: collapsed ? 'collapsed' : '' },
        h(
          'h2',
          {},
          h(
            'button',
            {
              type: 'button',
              class: 'hd',
              'aria-expanded': String(!collapsed),
              'data-focus': `ms:${id}`,
              onclick: () => {
                toggle(state.msCollapsed, id)
                keepFocus(renderMilestones)
              },
            },
            h(
              'span',
              {},
              g.project || 'No project',
              ' › ',
              g.milestone ? g.milestone.name : h('i', {}, 'No milestone'),
            ),
            h('span', { class: 'sub' }, `(${rows.length})`),
            g.milestone?.targetDate ? h('span', { class: 'pill' }, `due ${g.milestone.targetDate}`) : null,
            h('span', { class: 'sub' }, `${started} started`),
            noPri ? h('span', { class: 'pill' }, `${noPri} without priority`) : null,
            needYou
              ? h(
                  'span',
                  { class: 'pill', style: 'border-color:var(--you);color:var(--you)' },
                  `${needYou} PR${needYou > 1 ? 's need' : ' needs'} you`,
                )
              : null,
            h('span', { class: 'sub', 'aria-hidden': 'true' }, collapsed ? '▸' : '▾'),
          ),
        ),
        h(
          'div',
          { class: 'wrap' },
          h(
            'table',
            {},
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                ['Priority', 'Task', 'Status', 'Open PRs'].map((c) => h('th', { scope: 'col' }, c)),
              ),
            ),
            h(
              'tbody',
              {},
              rows.map((t) =>
                h(
                  'tr',
                  {},
                  h('td', { class: `pri pri-${taskPri(t)}` }, RANK_NAMES[taskPri(t)]),
                  h(
                    'td',
                    {},
                    link(t.url, t.kind === 'github' ? t.id.replace(/^[^/]+\//, '') : t.id),
                    ' ',
                    h('span', { class: 'title' }, t.title || ''),
                  ),
                  h('td', { class: 'sub' }, t.state || ''),
                  h(
                    'td',
                    {},
                    shownPrs.get(t.id).map((k) => {
                      const p = prs.get(k)
                      return h(
                        'div',
                        { title: p.reasons.join('; ') },
                        h('span', { class: 'dot', style: `background:${BUCKET_COLOR[p.bucket]}` }),
                        ' ',
                        link(p.url, `${p.repo}#${p.number}`),
                        h('span', { class: 'sub' }, ` ${p.isDraft ? 'draft · ' : ''}${p.reasons[0] || ''}`),
                      )
                    }),
                  ),
                ),
              ),
            ),
          ),
        ),
      )
    }),
  )
}

$('tabQueue').addEventListener('click', () => setView('queue'))
$('tabGraph').addEventListener('click', () => setView('graph'))
$('tabMilestones').addEventListener('click', () => setView('milestones'))
$('refresh').addEventListener('click', () => act('Starting a refresh', () => post('/api/refresh')))
for (const id of ['fAuthor', 'fDrafts', 'fInherit', 'fText', 'gYou', 'gArchived', 'mWithPrs', 'mBacklog'])
  $(id).addEventListener('input', renderView)
renderLegend()
void load()
setInterval(load, 30000)
