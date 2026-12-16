// Sorts each open PR into one bucket and gives it a rank. Pure: the inputs are the normalized
// PR (see github.mjs) and a context of linked issues, snoozes and configuration.

import {
  isVerifierConfirmation,
  parseApprovalCarryovers,
  parseFindingMarker,
  parseVerdicts,
  shaMatches,
} from './parse.mjs'

export const BUCKETS = [
  {
    id: 'needsYou',
    title: 'Needs you',
    hint: 'Your review or approval is requested, your approval went stale, or a reviewed PR on your account needs your go.',
  },
  {
    id: 'stalled',
    title: 'Stalled',
    hint: "You approved the current commit, an independent review of it is clean, CI has finished without failures and there's no conflict, yet it isn't merged. Nothing the queue can see is holding it.",
  },
  {
    id: 'needsFix',
    title: 'Needs fixes (agents)',
    hint: "A verifier found issues, CI fails, there's a conflict, or you requested changes. The author's agent acts next.",
  },
  {
    id: 'needsReview',
    title: 'Needs agent review',
    hint: 'Nothing independent has reviewed the current commit yet: no verifier verdict naming it, and no CodeRabbit or Copilot review. Not your review.',
  },
  {
    id: 'waiting',
    title: 'Waiting',
    hint: 'Reviewed at the current commit; waiting for CI, for the PR to leave draft, or for your review to be requested.',
  },
  { id: 'snoozed', title: 'Snoozed', hint: 'Hidden until the PR gets a new commit.' },
]

// Rank 1–4 are Urgent, High, Medium and Low; 5 is "linked, no priority"; 6 is "no linked issue".
export const RANK_LABELS = { 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'Low', 5: 'None', 6: '—' }

const norm = (login) =>
  String(login || '')
    .replace(/\[bot\]$/i, '')
    .toLowerCase()

// Normalizes a GitHub priority label or project field value (e.g. "P1", "priority: high",
// "Urgent") to the 1–4 scale, or 0 when it names no priority.
export function priorityFromName(name, map = {}) {
  const s = String(name || '')
    .trim()
    .toLowerCase()
  if (!s) return 0
  if (map[s] != null) return map[s]
  const p = /^(?:priority[\s:/_-]*)?p([0-4])$/.exec(s)
  // P0 is the most urgent; P3 and P4 are both low. A config map can say otherwise.
  if (p) return [1, 2, 3, 4, 4][Number(p[1])]
  const w = /^(?:priority[\s:/_-]*)?(urgent|critical|high|medium|normal|low)$/.exec(s)
  if (w) return { urgent: 1, critical: 1, high: 2, medium: 3, normal: 3, low: 4 }[w[1]]
  return 0
}

// Best (lowest) rank across a PR's own labels and its linked issues.
export function rankFor(pr, ctx) {
  let best = 6
  const labelRank = Math.min(...(pr.labels || []).map((l) => priorityFromName(l, ctx.priorityLabels) || 9), 9)
  if (labelRank < 9) best = labelRank
  for (const link of pr.links || []) {
    const issue = ctx.issues?.get(link)
    if (!issue) continue
    best = Math.min(best, issue.priority >= 1 && issue.priority <= 4 ? issue.priority : 5)
  }
  return best
}

// Text an agent posted, possibly from your own account: the agent footer, a Co-Authored-By
// trailer naming a model, or a verifier header.
const AGENT_TEXT =
  /🤖 Generated with|Generated (?:with|by) \[?(?:Claude|Codex)|Co-Authored-By: (?:Claude|Codex|GPT)|^(?:\*\*|#{1,6}[ \t]+)Verify[ \t]+[0-9a-f]{7,40}\b/im
// Older agent text from your account carries no footer. It reads like a report: it cites a
// commit, or runs long with Markdown structure. Short or plain comments count as yours.
const CITES_COMMIT =
  /`[0-9a-f]{7,40}`|\b(?:pushed|fixed|landed|rebased|restacked) (?:in|at|as|onto) `?[0-9a-f]{7,40}\b/i
const looksLikeReport = (b) =>
  CITES_COMMIT.test(b) || (b.length > 400 && /\*\*[^*]+\*\*|^#{1,6} |^[ \t]*[-*] |`[^`\n]+`|^```/m.test(b))
// Quoted lines (a reply quoting a bot or an agent) say nothing about who wrote the reply.
const unquoted = (text) =>
  String(text || '')
    .split('\n')
    .filter((l) => !/^[ \t]*>/.test(l))
    .join('\n')
// Only the agent footer or a model trailer. Not the report heuristic (every carry-over record
// cites commits, so it would accept any of them), and not a verifier header.
const AGENT_FOOTER =
  /🤖 Generated with|Generated (?:with|by) \[?(?:Claude|Codex)|Co-Authored-By: (?:Claude|Codex|GPT)/im
const hasAgentMarker = (body) => AGENT_FOOTER.test(unquoted(body))
export const isAgentText = (body) => {
  const b = unquoted(body)
  return AGENT_TEXT.test(b) || looksLikeReport(b)
}

// Automated accounts whose comments never answer a question (CI, coverage, previews, issue sync).
const NOT_A_REPLY = new Set([
  'github-actions',
  'sonarqubecloud',
  'codecov',
  'vercel',
  'netlify',
  'linear',
  'linear-code',
  'cla-assistant',
  'dependabot',
  'renovate',
])

// Logins whose comments are an agent's: `agentLogins` and the PR's bot author.
const agentLogins = (pr, ctx) => new Set([...(ctx.agentLogins || []), ...(pr.authorIsBot ? [pr.author] : [])].map(norm))

// True when an agent recorded that your approval at `approved` carries over to the current head:
// a carry-over record naming both full shas, posted by an agent login or from your account with
// an agent footer or trailer. A record for an older head counts for nothing.
function approvalCarriedOver(pr, ctx, approved) {
  if (!approved || !pr.headSha) return false
  const me = norm(ctx.login)
  const agents = agentLogins(pr, ctx)
  const head = pr.headSha.toLowerCase()
  return [...(pr.comments || []), ...(pr.reviews || [])].some((c) => {
    const login = norm(c.login)
    if (!agents.has(login) && !(login === me && hasAgentMarker(c.body))) return false
    return parseApprovalCarryovers(c.body).some((r) => r.head === head && r.approved === approved.toLowerCase())
  })
}

// Your latest comment or review on the PR when nothing an agent did came after it (no agent
// comment or review, no new head commit). Returns its time, or null when the ball isn't with agents.
// Your approvals ask nothing. On someone else's repository (an upstream PR) any other person's
// comment answers, since maintainers reply there rather than agents.
export function awaitingAgent(pr, ctx) {
  const me = norm(ctx.login)
  const agents = agentLogins(pr, ctx)
  const upstream = norm(pr.owner) !== me
  const bots = new Set([...NOT_A_REPLY, ...(ctx.reviewBots || []).map(norm)])
  let mine = null,
    agent = pr.headCommittedAt || null
  for (const c of [...(pr.comments || []), ...(pr.reviews || [])]) {
    if (!c.at) continue
    const login = norm(c.login)
    // Your approval asks nothing; anyone else's approval still counts as their reply.
    if (login === me && c.state === 'APPROVED') continue
    const replies =
      agents.has(login) || (login === me && isAgentText(c.body)) || (upstream && login !== me && !bots.has(login))
    if (login === me && !isAgentText(c.body)) {
      if (!mine || c.at > mine) mine = c.at
    } else if (replies && (!agent || c.at > agent)) agent = c.at
  }
  return mine && (!agent || mine > agent) ? mine : null
}

// Verifier findings settled in their threads (see "Threads" in the shared PR guide). A blocking
// finding is settled when you resolved its thread or an agent login (`agentLogins` or the PR's bot
// author) replied "Confirmed at" with its provenance line; agents all resolve as the same bot, so their resolving alone doesn't count.
// A nonblocking finding is settled once its thread is resolved. Null when no thread carries a
// `verify-finding:v1` marker.
export function verifierThreads(pr, ctx) {
  const me = norm(ctx.login)
  const agents = agentLogins(pr, ctx)
  const t = { blockingOpen: 0, blockingSettled: 0, nonblockingOpen: 0 }
  let any = false
  for (const thread of pr.threads || []) {
    const [first, ...replies] = thread.comments || []
    const finding = parseFindingMarker(first?.body)
    if (!finding) continue
    any = true
    if (!finding.blocking) {
      if (!thread.resolved) t.nonblockingOpen++
      continue
    }
    const settled =
      (thread.resolved && me && norm(thread.resolvedBy) === me) ||
      replies.some((r) => agents.has(norm(r.login)) && isVerifierConfirmation(r.body))
    if (settled) t.blockingSettled++
    else t.blockingOpen++
  }
  return any ? t : null
}

export function reviewState(pr, ctx) {
  const me = norm(ctx.login)
  const head = pr.headSha
  const bots = new Set((ctx.reviewBots || []).map(norm))

  const prVerdicts = []
  // A verifier hides the verdicts its newer one supersedes, so hidden ones don't count.
  for (const c of [...(pr.comments || []), ...(pr.reviews || [])]) {
    if (c.hidden) continue
    for (const v of parseVerdicts(c.body)) prVerdicts.push({ ...v, source: 'pr', at: c.at || null })
  }
  const linearVerdicts = []
  for (const link of pr.links || [])
    for (const c of ctx.issues?.get(link)?.comments || []) {
      // A plain string is a comment body without a time (older snapshots and tests).
      const { body, at = null } = typeof c === 'string' ? { body: c } : c
      for (const v of parseVerdicts(body)) linearVerdicts.push({ ...v, source: 'issue', at })
    }

  // A Linear issue can cover several PRs, so its verdicts count only when they name this head.
  // A marker's full head sha is preferred over the short one on the verdict line.
  const atHead = [...prVerdicts, ...linearVerdicts].filter((v) => shaMatches(v.head || v.sha, head))
  const verdictAtHead = atHead.some((v) => v.verdict === 'CLEAN') ? 'CLEAN' : atHead.length ? 'FINDINGS' : null
  // The details shown come from the newest marker on a verdict that agrees with verdictAtHead.
  // PR comments, reviews and Linear comments all carry their posting time; one without a time
  // ranks oldest.
  const marked = atHead
    .filter((v) => v.verdict === verdictAtHead && v.head)
    .toSorted((a, b) => String(a.at || '').localeCompare(String(b.at || '')))
    .at(-1)
  const verdictDetail = marked
    ? {
        blocking: marked.blocking,
        nonblocking: marked.nonblocking,
        outstanding: marked.outstanding,
        scope: marked.scope,
        reviewer: marked.reviewer,
        waitingOn: marked.waitingOn,
      }
    : null
  // The risk tier verifiers recorded at this head, for display only: no bucket or rank reads it.
  // A verifier may raise the tier but never lower it, so any `daniel` wins.
  const tier = ['daniel', 'low'].find((t) => atHead.some((v) => v.tier === t)) ?? null
  const staleVerdict = !verdictAtHead && prVerdicts.length > 0

  const botReviewsAtHead = [
    ...new Set(
      (pr.reviews || [])
        .filter(
          (r) =>
            bots.has(norm(r.login)) && r.state !== 'PENDING' && r.state !== 'DISMISSED' && shaMatches(r.commit, head),
        )
        .map((r) => norm(r.login)),
    ),
  ]
  const botSkipped = (pr.comments || []).some(
    (c) => norm(c.login) === 'coderabbitai' && /review skipped/i.test(c.body) && /bot user/i.test(c.body),
  )

  const mine = (pr.opinions || []).filter((o) => norm(o.login) === me)
  const latestMine = mine[mine.length - 1]
  const approvedExactly = latestMine?.state === 'APPROVED' && shaMatches(latestMine.commit, head)
  // An agent's carry-over record extends your latest approval to a head that only addresses your
  // feedback, so it counts as approved at head.
  const approvalCarried =
    latestMine?.state === 'APPROVED' && !approvedExactly && approvalCarriedOver(pr, ctx, latestMine.commit)
  const approvedAtHead = approvedExactly || approvalCarried
  const staleApproval = latestMine?.state === 'APPROVED' && !approvedAtHead
  const changesRequested = latestMine?.state === 'CHANGES_REQUESTED' && shaMatches(latestMine.commit, head)
  // Anyone else (a person, a review bot, an agent) whose standing opinion asks for changes.
  // Opinions are GitHub's latest approve-or-request per reviewer: a later comment doesn't clear one,
  // and neither do new commits, so it holds whatever commit it was on until they approve or it's dismissed.
  const othersRequestingChanges = (pr.opinions || [])
    .filter((o) => norm(o.login) !== me && o.state === 'CHANGES_REQUESTED')
    .map((o) => o.login)
  const requested = (pr.requested || []).some((l) => norm(l) === me)

  return {
    verdictAtHead,
    verdictLabels: [...new Set(atHead.map((v) => v.label).filter(Boolean))],
    verdictDetail,
    tier,
    verifierThreads: verifierThreads(pr, ctx),
    staleVerdict,
    botReviewsAtHead,
    botSkipped,
    reviewedAtHead: Boolean(verdictAtHead) || botReviewsAtHead.length > 0,
    approvedAtHead,
    approvalCarried,
    staleApproval,
    changesRequested,
    othersRequestingChanges,
    requested,
    awaitingAgent: awaitingAgent(pr, ctx),
  }
}

// Stalled needs CI that finished without failures, or none at all. Drafts too: their failures aren't
// the agents' job yet (see ciFailing), but they still aren't "green".
const CI_FINISHED_OK = new Set(['success', 'none'])
// Gates a verifier's marker can name that the queue doesn't check itself; any of them is a visible hold.
// (Your approval and CI are checked directly, so a marker's snapshot of those is ignored.)
const VERIFIER_HOLDS = new Set(['findings', 'comments', 'adr-approval', 'conflict', 'parent', 'hold'])

export function classifyPr(pr, ctx) {
  const r = reviewState(pr, ctx)
  const own = norm(pr.author) === norm(ctx.login)
  // CI runs once a PR leaves draft, so a draft's CI result says nothing yet.
  const ciFailing = !pr.isDraft && pr.ci?.status === 'failure'
  const conflict = pr.mergeable === 'CONFLICTING'
  const badges = []
  if (pr.isDraft) badges.push('draft')
  if (own) badges.push('your account')
  if (r.staleApproval) badges.push('approval stale')
  if (r.approvalCarried) badges.push('approval carried over')
  if (r.staleVerdict) badges.push('verify stale')
  if (r.botSkipped) badges.push('CodeRabbit skipped')

  const reasons = []
  let bucket
  // A blocking verifier finding whose thread isn't settled keeps the PR with the agents, even
  // when the newest verdict is CLEAN.
  const openBlocking = r.verifierThreads?.blockingOpen || 0
  const verifierHolds = (r.verdictDetail?.waitingOn || []).filter((g) => VERIFIER_HOLDS.has(g))
  const readyForYou =
    !pr.isDraft && r.reviewedAtHead && r.verdictAtHead !== 'FINDINGS' && !openBlocking && !ciFailing && !conflict
  // Your comment is the newest thing on the PR: whatever was requested of you, agents answer first.
  const yourTurn = !r.awaitingAgent
  // On someone else's repository (an upstream PR) the reply you wait for is a maintainer's.
  const upstream = norm(pr.owner) !== norm(ctx.login)
  const agentsOwe = Boolean(r.awaitingAgent) && !upstream
  if (r.requested && !r.approvedAtHead && yourTurn) reasons.push('your review is requested')
  if (!own && r.staleApproval && readyForYou && !r.requested && yourTurn)
    reasons.push('re-approve: your approval is on an older commit')
  if (own && readyForYou && yourTurn) reasons.push('needs your go (your account)')

  if (reasons.length) bucket = ctx.snoozes?.[pr.key] === pr.headSha ? 'snoozed' : 'needsYou'
  else if (r.verdictAtHead === 'FINDINGS' || openBlocking || ciFailing || conflict || r.changesRequested || agentsOwe) {
    bucket = 'needsFix'
    if (agentsOwe) reasons.push('your comment has no agent reply yet')
    if (r.verdictAtHead === 'FINDINGS') reasons.push('verifier found issues at head')
    if (openBlocking)
      reasons.push(`${openBlocking} blocking verifier ${openBlocking === 1 ? 'thread' : 'threads'} not settled`)
    if (r.changesRequested) reasons.push('you requested changes')
    if (ciFailing) reasons.push(`CI failing: ${pr.ci.failing.slice(0, 3).join(', ')}`)
    if (conflict) reasons.push('merge conflict')
  } else if (!r.reviewedAtHead) {
    bucket = 'needsReview'
    reasons.push(r.staleVerdict ? 'verified at an older commit only' : 'no independent review at head')
  } else if (
    r.approvedAtHead &&
    !r.awaitingAgent &&
    !r.othersRequestingChanges.length &&
    !verifierHolds.length &&
    CI_FINISHED_OK.has(pr.ci?.status ?? 'none')
  ) {
    // Approved, reviewed, green and conflict-free at the head, and nobody owes anyone a reply:
    // only a merge (or marking the draft ready) is left, and the queue can't see why it hasn't happened.
    bucket = ctx.snoozes?.[pr.key] === pr.headSha ? 'snoozed' : 'stalled'
    reasons.push(
      pr.isDraft
        ? 'approved and reviewed at head, but still a draft'
        : 'approved, reviewed and green at head; not merged',
    )
    const idle = idleFor(lastActivity(pr), ctx.now ?? Date.now())
    if (idle) reasons.push(`no activity for ${idle}`)
  } else {
    bucket = 'waiting'
    if (r.awaitingAgent) reasons.push('your comment awaits a reply')
    else if (r.othersRequestingChanges.length)
      reasons.push(`changes requested by ${r.othersRequestingChanges.join(', ')}`)
    else if (verifierHolds.length) reasons.push(`verifier says it waits on ${verifierHolds.join(', ')}`)
    else if (r.approvedAtHead) reasons.push('you approved at head')
    else if (pr.ci?.status === 'pending') reasons.push('CI pending')
    else if (pr.isDraft) reasons.push('reviewed draft, not yet ready')
    else reasons.push('reviewed; your review not requested yet')
  }

  if (r.awaitingAgent && bucket !== 'needsFix' && bucket !== 'waiting') badges.push('awaiting a reply')
  // Outside "needs fixes" the reasons don't mention CI or conflicts, so badges do.
  if (bucket !== 'needsFix') {
    if (conflict) badges.push('conflict')
    if (ciFailing) badges.push('CI failing')
  }
  const rank = rankFor(pr, ctx)
  return { bucket, reasons, badges, rank, priority: RANK_LABELS[rank], own, review: r }
}

// "3d", "5h" or "under an hour" since `since`, or null without a time.
export function idleFor(since, now) {
  if (!since) return null
  const h = Math.floor((now - Date.parse(since)) / 3_600_000)
  if (!(h >= 1)) return 'under an hour'
  return h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`
}

// The newest thing that happened on a PR: its head commit, a comment or a review.
export function lastActivity(pr) {
  let last = pr.headCommittedAt || null
  for (const c of [...(pr.comments || []), ...(pr.reviews || [])]) if (c.at && (!last || c.at > last)) last = c.at
  return last
}

// Default order: priority rank, then oldest first.
export function compareDefault(a, b) {
  return a.rank - b.rank || String(a.createdAt).localeCompare(String(b.createdAt))
}
