// Fetches everything and builds one snapshot: the classified queue plus the graph.

import { BUCKETS, classifyPr, compareDefault, priorityFromName, RANK_LABELS } from './classify.mjs'
import { resolveRefs, searchPrs } from './github.mjs'
import { buildGraph } from './graph.mjs'
import { inheritPriorities } from './inherit.mjs'
import { fetchLinear } from './linear.mjs'
import { parseGithubRefs, parseIssueKeys, prKeyFromUrl } from './parse.mjs'
import { readCodexIndex, readDesktopSessions, readPrWatchSubs } from './sessions.mjs'

// Pure part: links PRs to issues, classifies them and builds the graph.
export function assemble({ cfg, prs, linearIssues, refs, sessions, snoozes = {}, now = Date.now() }) {
  const issues = new Map(linearIssues || [])
  const owners = new Set(cfg.refOwners.map((o) => o.toLowerCase()))
  const prKeys = new Set(prs.map((p) => p.key))

  // Linear attachments that point at a PR link it to that issue even without a key in the text.
  const attached = new Map()
  for (const [id, i] of issues)
    for (const url of i.attachments || []) {
      const k = prKeyFromUrl(url)
      if (k) attached.set(k, [...(attached.get(k) || []), id])
    }

  const rows = prs.map((pr) => {
    const text = `${pr.title}\n${pr.body}`
    const links = new Set([...parseIssueKeys(text, cfg.linearTeams), ...(attached.get(pr.key) || [])])
    const prRefs = new Set()
    for (const r of parseGithubRefs(text, pr)) {
      if (!owners.has(r.owner.toLowerCase())) continue
      const key = `${r.owner}/${r.repo}#${r.number}`.toLowerCase()
      const found = refs?.get(key)
      if (found?.type === 'Issue') {
        // A GitHub issue's priority comes from its labels or a "Priority" project field.
        const ranks = [...found.labels, found.projectPriority]
          .map((n) => priorityFromName(n, cfg.priorityLabels))
          .filter(Boolean)
        if (!issues.has(key))
          issues.set(key, {
            kind: 'github',
            id: key,
            title: found.title,
            url: found.url,
            state: found.state,
            priority: ranks.length ? Math.min(...ranks) : 0,
            project: found.project || null,
            milestone: found.milestone || null,
            comments: [],
          })
        links.add(key)
      } else if (found?.type === 'PullRequest' && prKeys.has(key)) prRefs.add(key)
    }
    const withLinks = { ...pr, links: [...links] }
    const c = classifyPr(withLinks, {
      login: cfg.githubLogin,
      reviewBots: cfg.reviewBots,
      agentLogins: cfg.agentLogins,
      priorityLabels: cfg.priorityLabels,
      issues,
      snoozes,
      now,
    })
    return {
      key: pr.key,
      owner: pr.owner,
      repo: pr.repo,
      number: pr.number,
      url: pr.url,
      title: pr.title,
      isDraft: pr.isDraft,
      createdAt: pr.createdAt,
      updatedAt: pr.updatedAt,
      author: pr.author,
      authorIsBot: pr.authorIsBot,
      headSha: pr.headSha,
      headRef: pr.headRef,
      baseRef: pr.baseRef,
      ci: pr.ci,
      links: [...links],
      prRefs: [...prRefs],
      verifierLabels: c.review.verdictLabels,
      verifierWaitingOn: c.review.verdictDetail?.waitingOn || [],
      ...c,
    }
  })
  // A PR ranks at least as high as the work stacked on it or blocked by its issues.
  const inherited = inheritPriorities(rows, issues)
  for (const row of rows) {
    const up = inherited.get(row.key)
    row.ownRank = row.rank
    row.ownPriority = row.priority
    row.rank = up.rank
    row.priority = RANK_LABELS[up.rank]
    row.inherited = up.inherited
    row.blocking = up.blocking
  }
  rows.sort(compareDefault)

  const issueInfo = Object.fromEntries(
    [...new Set(rows.flatMap((r) => r.links))].map((id) => {
      const i = issues.get(id)
      return [
        id,
        {
          id,
          kind: i?.kind || (id.includes('#') ? 'github' : 'linear'),
          title: i?.title || null,
          url: i?.url || null,
          priority: i?.priority ?? null,
          state: i?.state || null,
          project: i?.project || null,
          milestone: i?.milestone || null,
        },
      ]
    }),
  )
  const graph = buildGraph({ prs: rows, issues, sessions })
  // Every open issue, for the Milestones view: Linear issues of the configured teams plus the
  // GitHub issues that open PRs link to.
  const prsByIssue = new Map()
  for (const r of rows) for (const id of r.links) prsByIssue.set(id, [...(prsByIssue.get(id) || []), r.key])
  const tasks = [...issues.values()]
    .filter((i) => (i.kind === 'github' ? i.state !== 'CLOSED' : !['completed', 'canceled'].includes(i.stateType)))
    .map((i) => ({
      id: i.id,
      kind: i.kind,
      title: i.title || null,
      url: i.url || null,
      priority: i.priority ?? 0,
      state: i.state || null,
      stateType: i.stateType || null,
      project: i.project || null,
      milestone: i.milestone || null,
      prs: prsByIssue.get(i.id) || [],
    }))
  const buckets = Object.fromEntries(
    BUCKETS.map((b) => [b.id, rows.filter((r) => r.bucket === b.id).map((r) => r.key)]),
  )
  return {
    generatedAt: new Date(now).toISOString(),
    login: cfg.githubLogin,
    buckets,
    bucketTitles: BUCKETS,
    prs: rows,
    issues: issueInfo,
    tasks,
    graph,
  }
}

// Network and file part: everything assemble() needs, plus warnings for sources that failed.
export async function fetchInputs(cfg, { gh, linear }) {
  const warnings = []
  const prs = await searchPrs(gh, cfg)

  const owners = new Set(cfg.refOwners.map((o) => o.toLowerCase()))
  const allRefs = prs.flatMap((pr) =>
    parseGithubRefs(`${pr.title}\n${pr.body}`, pr).filter((r) => owners.has(r.owner.toLowerCase())),
  )
  // GitHub references and Linear are independent, so they run at the same time.
  const refsTask = resolveRefs(gh, allRefs).catch((e) => {
    warnings.push(`GitHub references not resolved: ${e.message}`)
    return new Map()
  })
  let linearTask = Promise.resolve(new Map())
  if (!cfg.linearTeams.length) warnings.push('No linearTeams configured: Linear priorities are off.')
  else if (!linear)
    warnings.push(`No Linear key in keychain item "${cfg.linearKeychainService}": Linear priorities are off.`)
  else {
    const keys = prs.flatMap((pr) => parseIssueKeys(`${pr.title}\n${pr.body}`, cfg.linearTeams))
    linearTask = fetchLinear(
      linear,
      cfg.linearTeams,
      keys,
      prs.map((pr) => pr.key),
    ).catch((e) => {
      warnings.push(`Linear unavailable: ${e.message}`)
      return new Map()
    })
  }
  const [refs, linearIssues] = await Promise.all([refsTask, linearTask])

  const sessions = {
    desktop: readDesktopSessions(cfg.desktopSessionsDir),
    codex: readCodexIndex(cfg.codexIndex),
    subs: readPrWatchSubs(cfg.prWatchSubsDir),
  }
  return { prs, linearIssues, refs, sessions, warnings }
}
