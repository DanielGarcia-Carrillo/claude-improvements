// GitHub reads, all through `gh api graphql`. Read-only: nothing here writes to GitHub.

import { spawn } from 'node:child_process'
import fs from 'node:fs'

import { ciStatus } from './ci.mjs'
import { isVerifierConfirmation, parseFindingMarker } from './parse.mjs'

// A review thread's root comment (the finding) and its newest replies (where a verifier's
// confirmation lands). Older replies are fetched only when they could change the result.
const THREAD_FIELDS = `id isResolved resolvedBy { login }
  root: comments(first: 1) { nodes { body author { login } } }
  replies: comments(last: 10) { pageInfo { hasPreviousPage startCursor } nodes { body author { login } } }`

const PR_FIELDS = `
  id number title body url isDraft createdAt updatedAt mergeable headRefOid headRefName baseRefName isCrossRepository
  author { __typename login }
  repository { name owner { login } }
  labels(first: 20) { nodes { name } }
  reviewRequests(first: 20) { nodes { requestedReviewer { __typename ... on User { login } ... on Bot { login } } } }
  latestOpinionatedReviews(first: 20) { nodes { state author { login } commit { oid } } }
  reviews(last: 30) { nodes { state body submittedAt isMinimized author { login } commit { oid } comments(first: 1) { nodes { body } } } }
  comments(last: 40) { nodes { body createdAt isMinimized author { login } } }
  reviewThreads(last: 50) { pageInfo { hasPreviousPage startCursor } nodes { ${THREAD_FIELDS} } }
  timelineItems(last: 1, itemTypes: [READY_FOR_REVIEW_EVENT]) { nodes { ... on ReadyForReviewEvent { createdAt } } }
  commits(last: 1) { nodes { commit { oid committedDate statusCheckRollup { contexts(first: 100) { nodes { __typename
    ... on CheckRun { name status conclusion startedAt checkSuite { workflowRun { databaseId createdAt workflow { databaseId name } } } }
    ... on StatusContext { context state } } } } } } }`

// Search returns ids only, which is fast; the heavy fields are then fetched by id in parallel
// batches. One search page with every field takes 3–5 seconds and pages can't run in parallel.
const SEARCH_IDS = `query($q: String!, $after: String) {
  search(type: ISSUE, query: $q, first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { id } }
  }
}`
const BY_IDS = `query($ids: [ID!]!) { nodes(ids: $ids) { ... on PullRequest { ${PR_FIELDS} } } }`
const BATCH = 12
const OLDER_THREADS = `query($id: ID!, $before: String) { node(id: $id) { ... on PullRequest {
  reviewThreads(last: 50, before: $before) { pageInfo { hasPreviousPage startCursor } nodes { ${THREAD_FIELDS} } } } } }`
const OLDER_REPLIES = `query($id: ID!, $before: String) { node(id: $id) { ... on PullRequestReviewThread {
  comments(last: 100, before: $before) { pageInfo { hasPreviousPage startCursor } nodes { body author { login } } } } } }`
const MAX_PAGES = 20

// Fills in what the batch query cut off, so verifier findings are counted on busy PRs:
// - older review threads, page by page, when the PR has more than the newest 50;
// - older replies, only for a blocking verifier finding that the newest replies don't settle
//   (not resolved, and no "Confirmed at" among them). Other threads can't change the result.
// Mutates the raw nodes in place.
export async function completeThreads(gh, raw) {
  const threads = raw.reviewThreads
  if (!threads) return
  let page = threads.pageInfo
  for (let i = 0; page?.hasPreviousPage && i < MAX_PAGES; i++) {
    const older = (await gh(OLDER_THREADS, { id: raw.id, before: page.startCursor })).data.node?.reviewThreads
    if (!older) break
    threads.nodes = [...(older.nodes || []), ...(threads.nodes || [])]
    page = older.pageInfo
  }
  for (const t of threads.nodes || []) {
    let cut = t.replies?.pageInfo
    if (!cut?.hasPreviousPage || t.isResolved) continue
    if (!parseFindingMarker(t.root?.nodes?.[0]?.body)?.blocking) continue
    if ((t.replies.nodes || []).some((c) => isVerifierConfirmation(c.body))) continue
    const earlier = []
    for (let i = 0; cut?.hasPreviousPage && i < MAX_PAGES; i++) {
      const older = (await gh(OLDER_REPLIES, { id: t.id, before: cut.startCursor })).data.node?.comments
      if (!older) break
      earlier.unshift(...(older.nodes || []))
      cut = older.pageInfo
    }
    // The earliest page starts with the root comment.
    t.older = earlier
    t.complete = !cut?.hasPreviousPage
  }
}

const CONCURRENCY = 4

// Runs fn over items with at most `limit` calls in flight; keeps the order.
export async function mapLimit(items, limit, fn) {
  const out = Array.from({ length: items.length })
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n))

export function makeGh(cfg) {
  return function gh(query, variables = {}) {
    if (!fs.existsSync(cfg.ghPath))
      return Promise.reject(new Error(`${cfg.ghPath} not found (set ghPath in the config)`))
    return new Promise((resolve, reject) => {
      const child = spawn(cfg.ghPath, ['api', 'graphql', '--input', '-'], {
        env: { ...process.env, ...cfg.ghEnv },
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      let out = ''
      let err = ''
      const timer = setTimeout(() => child.kill('SIGTERM'), 90_000)
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (err += d))
      child.on('error', reject)
      // A gh that exits before reading its input makes the write fail with EPIPE; without a
      // listener that error would crash the server. The exit code reports the failure instead.
      child.stdin.on('error', () => {})
      child.on('close', (code) => {
        clearTimeout(timer)
        // GraphQL answers with partial data plus errors; keep the data.
        if (out.trim().startsWith('{')) {
          try {
            const res = JSON.parse(out)
            if (res.data) return resolve(res)
            return reject(new Error(`GraphQL: ${oneLine(JSON.stringify(res.errors || res))}`))
          } catch (e) {
            return reject(e)
          }
        }
        reject(new Error(`gh exited ${code}: ${oneLine(err)}`))
      })
      child.stdin.end(JSON.stringify({ query, variables }))
    })
  }
}

export async function searchPrs(gh, cfg) {
  const queries = [
    `is:pr is:open archived:false user:${cfg.githubLogin}`,
    // PRs you opened in other people's repositories; the first search has the rest.
    `is:pr is:open archived:false author:${cfg.githubLogin} -user:${cfg.githubLogin}`,
    ...cfg.extraSearches,
  ]
  const idLists = await Promise.all(
    queries.map(async (q) => {
      const ids = []
      let after = null
      for (let page = 0; page < 10; page++) {
        const { data } = await gh(SEARCH_IDS, { q, after })
        for (const node of data.search.nodes) if (node?.id) ids.push(node.id)
        if (!data.search.pageInfo.hasNextPage) break
        after = data.search.pageInfo.endCursor
      }
      return ids
    }),
  )
  const ids = [...new Set(idLists.flat())]
  const batches = await mapLimit(chunk(ids, BATCH), CONCURRENCY, async (batch) => {
    const nodes = (await gh(BY_IDS, { ids: batch })).data.nodes
    await Promise.all(nodes.filter((n) => n?.url).map((n) => completeThreads(gh, n)))
    return nodes
  })
  const ignoredAuthors = new Set(cfg.ignoreAuthors.map((a) => a.toLowerCase()))
  const ignoredRepos = new Set(cfg.ignoreRepos.map((r) => r.toLowerCase()))
  return batches
    .flat()
    .filter((node) => node?.url)
    .map((raw) => normalizePr(raw, { ignoreChecks: cfg.ignoreChecks }))
    .filter(
      (pr) => !ignoredAuthors.has(pr.author.toLowerCase()) && !ignoredRepos.has(`${pr.owner}/${pr.repo}`.toLowerCase()),
    )
}

// Drops failures of checks the config ignores (plain "check name" or "owner/repo:check name").
export function filterCi(ci, ignore, repoFull) {
  if (!ignore?.length || ci.status !== 'failure') return ci
  const skip = (name) => ignore.some((i) => i === name || i.toLowerCase() === `${repoFull}:${name}`.toLowerCase())
  const failing = ci.failing.filter((n) => !skip(n))
  return failing.length ? { ...ci, failing } : { status: 'success', failing: [] }
}

// A thread's comments in order: the root, then the replies. When the newest replies don't
// reach back to the root, older ones fetched by completeThreads fill the gap; without them the
// root stands in front of the newest replies.
function threadComments(t) {
  const replies = t.replies?.nodes || []
  if (!t.replies?.pageInfo?.hasPreviousPage) return replies
  if (t.older?.length && t.complete) return [...t.older, ...replies]
  return [...(t.root?.nodes || []), ...replies]
}

export function normalizePr(raw, { now = Date.now(), ignoreChecks = [] } = {}) {
  const owner = raw.repository.owner.login
  const repo = raw.repository.name
  return {
    key: `${owner}/${repo}#${raw.number}`.toLowerCase(),
    owner,
    repo,
    number: raw.number,
    url: raw.url,
    title: raw.title,
    body: raw.body || '',
    isDraft: raw.isDraft,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    mergeable: raw.mergeable,
    headSha: raw.headRefOid,
    headRef: raw.headRefName,
    // A fork PR's head branch lives in another repository, so it can't be a stack parent here.
    crossRepo: Boolean(raw.isCrossRepository),
    baseRef: raw.baseRefName,
    author: (raw.author?.login || 'ghost').replace(/\[bot\]$/i, ''),
    authorIsBot: raw.author?.__typename === 'Bot',
    labels: (raw.labels?.nodes || []).map((l) => l.name),
    requested: (raw.reviewRequests?.nodes || []).map((n) => n.requestedReviewer?.login).filter(Boolean),
    opinions: (raw.latestOpinionatedReviews?.nodes || []).map((r) => ({
      state: r.state,
      login: r.author?.login,
      commit: r.commit?.oid,
    })),
    // A review with only inline comments has an empty body; its first comment stands in for it.
    reviews: (raw.reviews?.nodes || []).map((r) => ({
      state: r.state,
      body: r.body || r.comments?.nodes?.[0]?.body || '',
      login: r.author?.login,
      commit: r.commit?.oid,
      at: r.submittedAt,
      ...(r.isMinimized ? { hidden: true } : {}),
    })),
    // A hidden (minimized) review or comment is marked, so superseded verdicts can be skipped.
    comments: (raw.comments?.nodes || []).map((c) => ({
      body: c.body || '',
      login: c.author?.login,
      at: c.createdAt,
      ...(c.isMinimized ? { hidden: true } : {}),
    })),
    // Review threads, for verifier findings settled in their thread (resolved or confirmed).
    threads: (raw.reviewThreads?.nodes || []).map((t) => ({
      resolved: Boolean(t.isResolved),
      resolvedBy: t.resolvedBy?.login || null,
      comments: threadComments(t).map((c) => ({ body: c?.body || '', login: c?.author?.login })),
    })),
    headCommittedAt: raw.commits?.nodes?.[0]?.commit?.committedDate || null,
    ci: filterCi(ciStatus(raw, now), ignoreChecks, `${owner}/${repo}`),
  }
}

const REF_FIELDS = `__typename
  ... on Issue { number title url state labels(first: 20) { nodes { name } } milestone { title dueOn } repository { name } }
  ... on PullRequest { number title url state }`
const PROJECT_FIELDS = `projectItems(first: 5) { nodes { fieldValueByName(name: "Priority") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }`

// Looks up `#n` references so issues (with priority labels) and PRs can be told apart.
// Returns Map "owner/repo#n" -> { type: "Issue"|"PullRequest", title, url, state, labels, projectPriority }.
export async function resolveRefs(gh, refs) {
  const out = new Map()
  const list = [...new Map(refs.map((r) => [`${r.owner}/${r.repo}#${r.number}`.toLowerCase(), r])).entries()]
  await mapLimit(chunk(list, 20), CONCURRENCY, async (batch) => {
    const build = (projects) =>
      `{ ${batch
        .map(
          ([, r], j) =>
            `r${j}: repository(owner: ${JSON.stringify(r.owner)}, name: ${JSON.stringify(r.repo)}) { issueOrPullRequest(number: ${r.number}) { ${REF_FIELDS}${
              projects ? ` ... on Issue { ${PROJECT_FIELDS} }` : ''
            } } }`,
        )
        .join('\n')} }`
    let res
    try {
      res = await gh(build(true))
    } catch {
      // A token without project access fails the whole query; retry without project fields.
      res = await gh(build(false))
    }
    batch.forEach(([key], j) => {
      const node = res.data[`r${j}`]?.issueOrPullRequest
      if (!node) return
      out.set(key, {
        type: node.__typename,
        title: node.title,
        url: node.url,
        state: node.state,
        labels: (node.labels?.nodes || []).map((l) => l.name),
        milestone: node.milestone
          ? { name: node.milestone.title, targetDate: node.milestone.dueOn?.slice(0, 10) || null, sortOrder: null }
          : null,
        project: node.repository?.name || null,
        projectPriority: (node.projectItems?.nodes || []).map((n) => n.fieldValueByName?.name).find(Boolean) || null,
      })
    })
  })
  return out
}

function oneLine(s, n = 300) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
}
