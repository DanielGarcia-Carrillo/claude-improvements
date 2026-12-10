// Priority inheritance: a PR ranks at least as high as the work waiting on it.
//
// Work waits on a PR P when it is downstream of P along these links, followed transitively:
// - a PR stacked on P (its base branch is P's head branch);
// - an open issue that one of P's linked issues blocks (Linear "blocks" relations);
// - from an issue, the open issues it blocks and the open PRs linked to it;
// - from a PR, its own stack children and the issues its linked issues block.
// Parent/sub-issue, "related" and plain #mentions don't count: they don't mean "can't land first".

import { RANK_LABELS } from './classify.mjs'
import { stackEdges } from './graph.mjs'

const push = (map, k, v) => (map.get(k) || map.set(k, []).get(k)).push(v)
const issueRank = (i) => (i.priority >= 1 && i.priority <= 4 ? i.priority : 5)
const isOpen = (i) => i && !['completed', 'canceled'].includes(i.stateType) && i.state !== 'CLOSED'

// rows: classified PR rows (key, repo, number, links, rank, headRef, baseRef, owner).
// issues: Map id -> issue (priority, relations, stateType or state).
// Returns Map key -> { rank, inherited, blocking }.
export function inheritPriorities(rows, issues) {
  const byKey = new Map(rows.map((r) => [r.key, r]))
  const stackChildren = new Map()
  for (const e of stackEdges(rows)) push(stackChildren, e.from, e.to)
  const blocks = new Map()
  for (const [id, i] of issues) for (const r of i.relations || []) if (r.type === 'blocks') push(blocks, id, r.id)
  const prsByIssue = new Map()
  for (const r of rows) for (const id of r.links || []) push(prsByIssue, id, r.key)

  const label = (node) => {
    const [type, id] = splitNode(node)
    if (type === 'pr') {
      const r = byKey.get(id)
      return `${r.repo}#${r.number}`
    }
    return issues.get(id)?.kind === 'github' ? id.replace(/^[^/]+\//, '') : id
  }
  const ownRank = (node) => {
    const [type, id] = splitNode(node)
    return type === 'pr' ? byKey.get(id).rank : issueRank(issues.get(id))
  }
  // Each edge says why the target waits on the source.
  const next = (node) => {
    const [type, id] = splitNode(node)
    const out = []
    const blockedBy = (issueId) => {
      for (const b of blocks.get(issueId) || [])
        if (isOpen(issues.get(b))) out.push({ to: `issue:${b}`, kind: 'blocks', via: issueId })
    }
    if (type === 'pr') {
      for (const c of stackChildren.get(id) || []) out.push({ to: `pr:${c}`, kind: 'stacked' })
      for (const a of byKey.get(id).links || []) blockedBy(a)
    } else {
      blockedBy(id)
      for (const p of prsByIssue.get(id) || []) out.push({ to: `pr:${p}`, kind: 'implements' })
    }
    return out
  }

  const result = new Map()
  for (const row of rows) {
    const start = `pr:${row.key}`
    const parent = new Map([[start, null]])
    const queue = [start]
    while (queue.length) {
      const n = queue.shift()
      for (const e of next(n)) {
        if (parent.has(e.to)) continue
        parent.set(e.to, { from: n, ...e })
        queue.push(e.to)
      }
    }
    // The highest-priority node downstream; ties go to the nearest (BFS order).
    let best = null
    for (const n of parent.keys()) if (n !== start && (!best || ownRank(n) < ownRank(best))) best = n

    let inherited = null
    if (best && ownRank(best) < row.rank) {
      const steps = []
      for (let n = best; parent.get(n); n = parent.get(n).from) steps.unshift(parent.get(n))
      inherited = {
        rank: ownRank(best),
        from: label(best),
        steps: steps.map((s) => describe(s, label)),
      }
    }
    const direct = next(start)
    result.set(row.key, {
      rank: inherited ? inherited.rank : row.rank,
      inherited,
      blocking: {
        stacked: direct
          .filter((e) => e.kind === 'stacked')
          .map((e) => ({ key: splitNode(e.to)[1], label: label(e.to), priority: RANK_LABELS[ownRank(e.to)] })),
        issues: direct
          .filter((e) => e.kind === 'blocks')
          .map((e) => ({
            id: splitNode(e.to)[1],
            label: label(e.to),
            via: e.via,
            priority: RANK_LABELS[ownRank(e.to)],
          })),
        downstream: parent.size - 1,
      },
    })
  }
  return result
}

function describe(step, label) {
  const to = label(step.to)
  if (step.kind === 'stacked') return `${to} is stacked on ${label(step.from)}`
  if (step.kind === 'blocks') return `${step.via} blocks ${to}`
  return `${to} implements ${label(step.from)}`
}

function splitNode(node) {
  const i = node.indexOf(':')
  return [node.slice(0, i), node.slice(i + 1)]
}
