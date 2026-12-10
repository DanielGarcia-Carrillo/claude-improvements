// Linear reads through the GraphQL API with a read-only personal API key from the macOS
// keychain. The key is read at the point of use and never logged.

import { execFile } from 'node:child_process'

import { prKeyFromUrl } from './parse.mjs'

const ENDPOINT = 'https://api.linear.app/graphql'

export function readKeychain(service) {
  return new Promise((resolve) => {
    execFile('/usr/bin/security', ['find-generic-password', '-s', service, '-w'], { timeout: 10_000 }, (err, stdout) =>
      resolve(err ? null : stdout.trim() || null),
    )
  })
}

export function makeLinear(key, fetchImpl = fetch) {
  return async function linear(query, variables = {}) {
    const res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: key },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(60_000),
    })
    const json = await res.json().catch(() => null)
    if (!res.ok && !json?.data)
      throw new Error(`Linear HTTP ${res.status}: ${JSON.stringify(json?.errors?.[0]?.message || '')}`)
    if (!json?.data) throw new Error(`Linear: ${JSON.stringify(json?.errors?.[0]?.message || json)}`)
    return json
  }
}

const OPEN = `query($teams: [String!], $after: String) {
  issues(first: 50, after: $after, filter: { team: { key: { in: $teams } }, state: { type: { nin: ["completed", "canceled"] } } }) {
    pageInfo { hasNextPage endCursor }
    nodes {
      identifier title url priority state { name type } attachments(first: 10) { nodes { url } }
      project { name } projectMilestone { name targetDate sortOrder }
      relations(first: 25) { nodes { type relatedIssue { identifier } } }
    }
  }
}`

const DETAIL = `identifier title url priority state { name type }
  project { name } projectMilestone { name targetDate sortOrder }
  parent { identifier }
  children(first: 25) { nodes { identifier } }
  relations(first: 25) { nodes { type relatedIssue { identifier } } }
  attachments(first: 10) { nodes { url } }
  comments(first: 50) { nodes { body createdAt } }`

const toIssue = (n) => ({
  kind: 'linear',
  id: n.identifier,
  title: n.title,
  url: n.url,
  priority: n.priority || 0,
  state: n.state?.name,
  stateType: n.state?.type,
  project: n.project?.name || null,
  milestone: n.projectMilestone
    ? {
        name: n.projectMilestone.name,
        targetDate: n.projectMilestone.targetDate || null,
        sortOrder: n.projectMilestone.sortOrder ?? null,
      }
    : null,
  attachments: (n.attachments?.nodes || []).map((a) => a.url),
  parent: n.parent?.identifier || null,
  children: (n.children?.nodes || []).map((c) => c.identifier),
  relations: (n.relations?.nodes || [])
    .map((r) => ({ type: r.type, id: r.relatedIssue?.identifier }))
    .filter((r) => r.id),
  comments: (n.comments?.nodes || []).map((c) => ({ body: c.body || '', at: c.createdAt || null })),
})

// Open issues of the teams (for priorities and attachment URLs), then full detail (relations,
// comments with verifier verdicts) for the issues open PRs link to: the keys named in their text,
// and the open issues whose Linear attachments point at one of `prKeys`.
export async function fetchLinear(linear, teams, keys, prKeys = []) {
  const openPages = async () => {
    const found = []
    let after = null
    for (let page = 0; page < 20; page++) {
      const { data } = await linear(OPEN, { teams, after })
      found.push(...data.issues.nodes.map(toIssue))
      if (!data.issues.pageInfo.hasNextPage) break
      after = data.issues.pageInfo.endCursor
    }
    return found
  }
  const fetchBatch = async (batch) => {
    const q = `{ ${batch.map((k, j) => `i${j}: issue(id: ${JSON.stringify(k)}) { ${DETAIL} }`).join('\n')} }`
    const { data } = await linear(q)
    return batch
      .map((_, j) => data[`i${j}`])
      .filter(Boolean)
      .map(toIssue)
  }
  // Linear answers a query with `data: null` when one of its keys doesn't resolve (a typo, or an
  // issue of another workspace), which would lose the whole batch. A failed batch is retried one
  // key at a time, and a key that fails on its own is left out.
  const one = (key) => fetchBatch([key]).catch(() => [])
  const details = async (wanted) => {
    const batches = Array.from({ length: Math.ceil(wanted.length / 10) }, (_, i) => wanted.slice(i * 10, i * 10 + 10))
    const results = await Promise.all(
      batches.map((batch) =>
        fetchBatch(batch).catch(async () => (batch.length > 1 ? (await Promise.all(batch.map(one))).flat() : [])),
      ),
    )
    return results.flat()
  }
  const named = [...new Set(keys)]
  const [open, detailed] = await Promise.all([openPages(), details(named)])
  // An issue linked to a PR only by an attachment is known after the open-issue pages, and their
  // records carry no comments, so its verdicts need a second detail pass.
  const prs = new Set(prKeys.map((k) => k.toLowerCase()))
  const have = new Set(named)
  const attachedOnly = open
    .filter((i) => !have.has(i.id) && i.attachments.some((u) => prs.has(prKeyFromUrl(u))))
    .map((i) => i.id)
  const attached = await details(attachedOnly)
  // Detail records (with relations and comments) win over the lighter open-issue records.
  return new Map([...open, ...detailed, ...attached].map((i) => [i.id, i]))
}
