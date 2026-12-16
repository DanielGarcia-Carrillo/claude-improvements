import assert from 'node:assert/strict'
import { test } from 'node:test'

import { classifyPr, compareDefault, priorityFromName } from '../lib/classify.mjs'
import { filterCi } from '../lib/github.mjs'
import { cfg, HEAD, OLD, pr, verify } from './fixtures.mjs'

const ctx = (over = {}) => ({
  login: cfg.githubLogin,
  reviewBots: cfg.reviewBots,
  priorityLabels: {},
  issues: new Map(),
  snoozes: {},
  ...over,
})
const approval = (commit) => ({ login: 'owner-human', state: 'APPROVED', commit })

test('a requested review is yours until you approve at head', () => {
  const p = pr({ requested: ['owner-human'], comments: [verify(HEAD, 'CLEAN')] })
  assert.equal(classifyPr(p, ctx()).bucket, 'needsYou')
  const approved = classifyPr({ ...p, opinions: [approval(HEAD)] }, ctx())
  assert.equal(approved.bucket, 'stalled')
  assert.ok(approved.review.approvedAtHead)
})

test('an approval on an older commit is stale', () => {
  const c = classifyPr(pr({ requested: ['owner-human'], opinions: [approval(OLD)] }), ctx())
  assert.equal(c.bucket, 'needsYou')
  assert.ok(c.badges.includes('approval stale'))
})

test('a stale approval without a re-request is yours only once the PR is ready again', () => {
  const ready = classifyPr(pr({ opinions: [approval(OLD)], comments: [verify(HEAD, 'CLEAN')] }), ctx())
  assert.equal(ready.bucket, 'needsYou')
  assert.match(ready.reasons[0], /re-approve/)
  const unreviewed = classifyPr(pr({ opinions: [approval(OLD)] }), ctx())
  assert.equal(unreviewed.bucket, 'needsReview')
})

test('own-account PRs need your go once reviewed at head', () => {
  const own = { author: 'owner-human', authorIsBot: false }
  assert.equal(classifyPr(pr({ ...own, comments: [verify(HEAD, 'CLEAN')] }), ctx()).bucket, 'needsYou')
  assert.equal(classifyPr(pr({ ...own }), ctx()).bucket, 'needsReview')
  assert.equal(classifyPr(pr({ ...own, isDraft: true, comments: [verify(HEAD, 'CLEAN')] }), ctx()).bucket, 'waiting')
})

test('findings, failing CI and conflicts go to the agents', () => {
  assert.equal(classifyPr(pr({ comments: [verify(HEAD, 'FINDINGS')] }), ctx()).bucket, 'needsFix')
  assert.equal(classifyPr(pr({ ci: { status: 'failure', failing: ['build'] } }), ctx()).bucket, 'needsFix')
  assert.equal(classifyPr(pr({ mergeable: 'CONFLICTING' }), ctx()).bucket, 'needsFix')
})

test("a draft's CI result doesn't count", () => {
  const c = classifyPr(pr({ isDraft: true, ci: { status: 'failure', failing: ['ci completed'] } }), ctx())
  assert.equal(c.bucket, 'needsReview')
  assert.ok(!c.badges.includes('CI failing'))
})

test("independent review at head: Verify, CodeRabbit or Copilot; stale ones don't count", () => {
  assert.equal(classifyPr(pr({ comments: [verify(OLD, 'CLEAN')] }), ctx()).bucket, 'needsReview')
  assert.ok(classifyPr(pr({ comments: [verify(OLD, 'CLEAN')] }), ctx()).badges.includes('verify stale'))
  const cr = pr({ reviews: [{ login: 'coderabbitai[bot]', state: 'COMMENTED', body: '', commit: HEAD }] })
  assert.equal(classifyPr(cr, ctx()).bucket, 'waiting')
  const crOld = pr({ reviews: [{ login: 'coderabbitai', state: 'COMMENTED', body: '', commit: OLD }] })
  assert.equal(classifyPr(crOld, ctx()).bucket, 'needsReview')
})

test('CLEAN at head wins over FINDINGS at the same head', () => {
  const c = classifyPr(pr({ comments: [verify(HEAD, 'FINDINGS'), verify(HEAD, 'CLEAN', 're-verify')] }), ctx())
  assert.equal(c.review.verdictAtHead, 'CLEAN')
})

test("verdicts on a linked issue count only at this PR's head", () => {
  const issues = new Map([['ABC-1', { priority: 2, comments: [`**Verify ${HEAD.slice(0, 8)}: CLEAN** · v`] }]])
  assert.equal(classifyPr(pr({ links: ['ABC-1'] }), ctx({ issues })).review.verdictAtHead, 'CLEAN')
  const other = new Map([['ABC-1', { priority: 2, comments: [`**Verify ${OLD.slice(0, 8)}: CLEAN**`] }]])
  const c = classifyPr(pr({ links: ['ABC-1'] }), ctx({ issues: other }))
  assert.equal(c.review.verdictAtHead, null)
  assert.equal(c.review.staleVerdict, false)
})

test('snoozing hides a needs-you PR until the head changes', () => {
  const p = pr({ requested: ['owner-human'] })
  assert.equal(classifyPr(p, ctx({ snoozes: { [p.key]: HEAD } })).bucket, 'snoozed')
  assert.equal(classifyPr(p, ctx({ snoozes: { [p.key]: OLD } })).bucket, 'needsYou')
})

test("rank: best linked priority, then 'no priority', then no link; ties by age", () => {
  const issues = new Map([
    ['ABC-1', { priority: 3 }],
    ['ABC-2', { priority: 1 }],
    ['ABC-3', { priority: 0 }],
  ])
  assert.equal(classifyPr(pr({ links: ['ABC-1', 'ABC-2'] }), ctx({ issues })).rank, 1)
  assert.equal(classifyPr(pr({ links: ['ABC-3'] }), ctx({ issues })).rank, 5)
  assert.equal(classifyPr(pr({ links: [] }), ctx({ issues })).rank, 6)
  assert.equal(classifyPr(pr({ labels: ['priority: high'] }), ctx()).rank, 2)
  const rows = [
    { rank: 6, createdAt: '2026-01-01' },
    { rank: 2, createdAt: '2026-03-01' },
    { rank: 2, createdAt: '2026-02-01' },
  ].toSorted(compareDefault)
  assert.deepEqual(
    rows.map((r) => `${r.rank}@${r.createdAt}`),
    ['2@2026-02-01', '2@2026-03-01', '6@2026-01-01'],
  )
})

test('priority names: P-levels, words and config overrides', () => {
  assert.equal(priorityFromName('P0'), 1)
  assert.equal(priorityFromName('p2'), 3)
  assert.equal(priorityFromName('Priority: Urgent'), 1)
  assert.equal(priorityFromName('low'), 4)
  assert.equal(priorityFromName('bug'), 0)
  assert.equal(priorityFromName('hotfix', { hotfix: 1 }), 1)
})

test('ignored checks: global and per-repo', () => {
  const ci = { status: 'failure', failing: ['cla', 'build'] }
  assert.deepEqual(filterCi(ci, ['cla'], 'me/app'), { status: 'failure', failing: ['build'] })
  assert.deepEqual(filterCi({ status: 'failure', failing: ['cla'] }, ['me/app:cla'], 'me/app'), {
    status: 'success',
    failing: [],
  })
  assert.deepEqual(filterCi({ status: 'failure', failing: ['cla'] }, ['me/other:cla'], 'me/app').status, 'failure')
})

test('your unanswered comment hands the PR back to the agents', () => {
  const base = {
    requested: ['owner-human'],
    headCommittedAt: '2026-12-03T10:00:00Z',
    comments: [{ ...verify(HEAD, 'CLEAN'), at: '2026-12-03T11:00:00Z' }],
  }
  const asked = { login: 'owner-human', body: 'Why is this optional?', at: '2026-12-03T12:00:00Z' }
  const waiting = classifyPr(pr({ ...base, comments: [...base.comments, asked] }), ctx())
  assert.equal(waiting.bucket, 'needsFix')
  assert.ok(waiting.reasons.includes('your comment has no agent reply yet'))

  // An agent reply, from the bot or from your account with the agent footer, gives it back to you.
  const fromBot = { login: 'agent-bot', body: 'Fixed.', at: '2026-12-03T13:00:00Z' }
  assert.equal(classifyPr(pr({ ...base, comments: [...base.comments, asked, fromBot] }), ctx()).bucket, 'needsYou')
  const footer = {
    login: 'owner-human',
    body: 'Fixed.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)',
    at: '2026-12-03T13:00:00Z',
  }
  assert.equal(classifyPr(pr({ ...base, comments: [...base.comments, asked, footer] }), ctx()).bucket, 'needsYou')

  // So does a newer head commit, and a review comment counts like any other.
  assert.equal(
    classifyPr(pr({ ...base, headCommittedAt: '2026-12-03T14:00:00Z', comments: [...base.comments, asked] }), ctx())
      .bucket,
    'needsYou',
  )
  const review = { login: 'owner-human', state: 'COMMENTED', body: '', commit: HEAD, at: '2026-12-03T12:00:00Z' }
  assert.equal(classifyPr(pr({ ...base, reviews: [review] }), ctx()).bucket, 'needsFix')

  // A configured agent login answers too, even on a PR you opened.
  const own = pr({
    ...base,
    author: 'owner-human',
    authorIsBot: false,
    comments: [...base.comments, asked, { login: 'helper-bot', body: 'Done.', at: '2026-12-03T13:00:00Z' }],
  })
  assert.equal(classifyPr(own, ctx()).review.awaitingAgent, asked.at)
  assert.equal(classifyPr(own, ctx({ agentLogins: ['helper-bot'] })).review.awaitingAgent, null)
})

test("unsigned report-style text from your account counts as an agent's", async () => {
  const { isAgentText } = await import('../lib/classify.mjs')
  assert.ok(isAgentText('Two parts to this, pushed in 55d6a2e. Covered both.'))
  assert.ok(isAgentText('CI fails on `a4c6546` only in the upstream check.'))
  assert.ok(isAgentText(`**Summary**\n\n${'Detail. '.repeat(90)}`))
  assert.ok(!isAgentText('This looks good just resolve build errors'))
  assert.ok(!isAgentText('Are these actually all possibly undefined?'))
})

test("quoting a bot doesn't make your comment an agent's", async () => {
  const { isAgentText } = await import('../lib/classify.mjs')
  const quote = `> ### Comparison: inconclusive\n> ${'**Run** `abc1234` details. '.repeat(30)}\n\nWhy is this inconclusive?`
  assert.ok(!isAgentText(quote))
  assert.ok(isAgentText('Upstream check fails.\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_'))
  assert.ok(isAgentText(`\`emulator-ui\` fails on purpose here. ${'The middleware logs a storage error. '.repeat(12)}`))
})

test('on an upstream PR your unanswered comment waits for the maintainers', () => {
  const p = pr({
    owner: 'upstream-org',
    author: 'owner-human',
    authorIsBot: false,
    headCommittedAt: '2026-12-03T10:00:00Z',
    comments: [
      { ...verify(HEAD, 'CLEAN'), at: '2026-12-03T11:00:00Z' },
      { login: 'owner-human', body: 'Is this still maintained?', at: '2026-12-03T12:00:00Z' },
    ],
  })
  const c = classifyPr(p, ctx())
  assert.equal(c.bucket, 'waiting')
  assert.ok(c.reasons.includes('your comment awaits a reply'))
})

test('approvals, quoted footers and upstream maintainers in the reply rule', async () => {
  const { isAgentText } = await import('../lib/classify.mjs')
  const base = {
    requested: ['owner-human'],
    headCommittedAt: '2026-12-03T10:00:00Z',
    comments: [{ ...verify(HEAD, 'CLEAN'), at: '2026-12-03T11:00:00Z' }],
  }
  // An approval after the last agent activity asks nothing.
  const approved = pr({
    ...base,
    opinions: [{ login: 'owner-human', state: 'APPROVED', commit: HEAD }],
    reviews: [{ login: 'owner-human', state: 'APPROVED', body: '', commit: HEAD, at: '2026-12-03T12:00:00Z' }],
  })
  const c = classifyPr(approved, ctx())
  assert.equal(c.review.awaitingAgent, null)
  assert.equal(c.bucket, 'stalled')
  // An agent's approving review answers your question like any other reply.
  const q = { login: 'owner-human', body: 'Why?', at: '2026-12-03T12:00:00Z' }
  const agentApproval = { login: 'agent-bot', state: 'APPROVED', body: '', commit: HEAD, at: '2026-12-03T13:00:00Z' }
  assert.equal(
    classifyPr(pr({ ...base, comments: [...base.comments, q], reviews: [agentApproval] }), ctx()).review.awaitingAgent,
    null,
  )
  // Quoting an agent's footer doesn't make your question an agent's.
  assert.ok(!isAgentText('> Done.\n> 🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nWhy?'))
  // On an upstream PR a maintainer's reply ends the wait; CI bots don't.
  const asked = { login: 'owner-human', body: 'Still maintained?', at: '2026-12-03T12:00:00Z' }
  const up = (extra) =>
    pr({
      ...base,
      owner: 'upstream-org',
      author: 'owner-human',
      authorIsBot: false,
      comments: [...base.comments, asked, extra],
    })
  assert.equal(
    classifyPr(up({ login: 'maintainer', body: 'Yes.', at: '2026-12-03T13:00:00Z' }), ctx()).review.awaitingAgent,
    null,
  )
  assert.equal(
    classifyPr(up({ login: 'github-actions', body: 'Preview ready', at: '2026-12-03T13:00:00Z' }), ctx()).review
      .awaitingAgent,
    asked.at,
  )
})

test('a verify:v1 marker gives counts and gates, and its full head decides the match', () => {
  const BASE = '0123456789abcdef0123456789abcdef01234567'
  const body = (head, verdict) =>
    `**Verify ${HEAD.slice(0, 8)}: ${verdict}** · v\n<!-- verify:v1 verdict=${verdict} head=${head} base=${BASE} blocking=0 nonblocking=2 outstanding=0 scope=full reviewer=codex session=- waiting_on=daniel-approval,ci -->`
  const c = classifyPr(pr({ comments: [verify(HEAD, 'FINDINGS'), { login: 'x', body: body(HEAD, 'CLEAN') }] }), ctx())
  assert.equal(c.review.verdictAtHead, 'CLEAN')
  assert.deepEqual(c.review.verdictDetail, {
    blocking: 0,
    nonblocking: 2,
    outstanding: 0,
    scope: 'full',
    reviewer: 'codex',
    waitingOn: ['daniel-approval', 'ci'],
  })
  // Same 8-char prefix, but the marker's full head is another commit: not a verdict at head.
  const other = `${HEAD.slice(0, 8)}${'0'.repeat(32)}`
  const s = classifyPr(pr({ comments: [{ login: 'x', body: body(other, 'CLEAN') }] }), ctx())
  assert.equal(s.review.verdictAtHead, null)
  // An older verdict without a marker still counts, with no detail.
  assert.equal(classifyPr(pr({ comments: [verify(HEAD, 'CLEAN')] }), ctx()).review.verdictDetail, null)
})

test('a risk tier is reported at head and never moves a PR', () => {
  const BASE = '0123456789abcdef0123456789abcdef01234567'
  const at = (tier, { head = HEAD, wait = 'daniel-approval' } = {}) => ({
    login: 'x',
    body: `**Verify ${head.slice(0, 8)}: CLEAN** · v\n<!-- verify:v1 verdict=CLEAN head=${head} base=${BASE} blocking=0 nonblocking=0 outstanding=0 scope=full reviewer=codex session=- waiting_on=${wait}${tier} -->`,
  })
  const tierOf = (...comments) => classifyPr(pr({ comments }), ctx()).review.tier
  assert.equal(tierOf(at(' tier=low')), 'low')
  assert.equal(tierOf(at(' tier=daniel')), 'daniel')
  assert.equal(tierOf(at('')), null)
  assert.equal(tierOf(at(' tier=medium')), null)
  assert.equal(tierOf(verify(HEAD, 'CLEAN')), null)
  // A raised tier stays raised, whichever verdict is newer; a tier at another commit doesn't count.
  assert.equal(tierOf(at(' tier=daniel'), at(' tier=low')), 'daniel')
  assert.equal(tierOf(at(' tier=low'), at(' tier=daniel')), 'daniel')
  assert.equal(tierOf(at(' tier=low', { head: 'f'.repeat(40) })), null)

  // Everything but the tier is the same with, without and with an unknown one, including an approved
  // PR that only the marker's `hold` keeps out of "Stalled".
  const approved = { opinions: [approval(HEAD)] }
  for (const [bucket, wait, over] of [
    ['waiting', 'daniel-approval', {}],
    ['needsYou', 'daniel-approval', { requested: ['owner-human'] }],
    ['stalled', 'none', approved],
    ['waiting', 'hold', approved],
  ]) {
    const placed = (tier) => {
      const { review, ...rest } = classifyPr(pr({ ...over, comments: [at(tier, { wait })] }), ctx())
      return { ...rest, review: { ...review, tier: null } }
    }
    assert.equal(placed('').bucket, bucket)
    for (const tier of [' tier=low', ' tier=daniel', ' tier=medium']) assert.deepEqual(placed(tier), placed(''), tier)
  }
})

const carry = (
  approved,
  head,
  login = 'agent-bot',
  footer = '\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)',
) => ({
  login,
  body: `**Approval carries over: \`${approved.slice(0, 8)}\` → \`${head.slice(0, 8)}\`** · Claude Code\n<!-- approval-carryover:v1 approved=${approved} head=${head} -->\n\n- rename: fixed${footer}`,
})

test('an approval carry-over record to the current head counts as approved at head', () => {
  const base = { opinions: [approval(OLD)] }
  const c = classifyPr(pr({ ...base, comments: [verify(HEAD, 'CLEAN'), carry(OLD, HEAD)] }), ctx())
  assert.equal(c.review.approvedAtHead, true)
  assert.equal(c.review.approvalCarried, true)
  assert.equal(c.review.staleApproval, false)
  assert.ok(c.badges.includes('approval carried over'))
  assert.ok(!c.badges.includes('approval stale'))
  assert.ok(!c.reasons.some((r) => /re-approve/.test(r)))
  // Approved (carried over), verified CLEAN and green at head: only the merge is left.
  assert.equal(c.bucket, 'stalled')
  // Agent text from your own account counts; your plain comment and other people's don't.
  const mineAgent = classifyPr(pr({ ...base, comments: [carry(OLD, HEAD, 'owner-human')] }), ctx())
  assert.equal(mineAgent.review.approvalCarried, true)
  for (const rec of [carry(OLD, HEAD, 'owner-human', ''), carry(OLD, HEAD, 'stranger')]) {
    const c2 = classifyPr(pr({ ...base, comments: [verify(HEAD, 'CLEAN'), rec] }), ctx())
    assert.equal(c2.review.approvalCarried, false)
    assert.ok(c2.badges.includes('approval stale'))
  }
  // An agent login from the config counts too.
  const cfgAgent = classifyPr(pr({ ...base, comments: [carry(OLD, HEAD, 'helper')] }), ctx({ agentLogins: ['helper'] }))
  assert.equal(cfgAgent.review.approvalCarried, true)
})

test('a carry-over record for an older head or another approval counts for nothing', () => {
  const MID = '1111111111111111111111111111111111111111'
  const older = classifyPr(pr({ opinions: [approval(OLD)], comments: [verify(HEAD, 'CLEAN'), carry(OLD, MID)] }), ctx())
  assert.equal(older.review.approvedAtHead, false)
  assert.match(older.reasons[0], /re-approve/)
  // The record names an approval that isn't your latest one.
  const other = classifyPr(pr({ opinions: [approval(MID)], comments: [carry(OLD, HEAD)] }), ctx())
  assert.equal(other.review.approvalCarried, false)
  // Without an approval there is nothing to carry over.
  assert.equal(classifyPr(pr({ comments: [carry(OLD, HEAD)] }), ctx()).review.approvedAtHead, false)
})

test('a delta check at the new head counts as a verdict at head', () => {
  const BASE = '0123456789abcdef0123456789abcdef01234567'
  const body = `**Verify ${HEAD.slice(0, 8)}: CLEAN** · Claude Code verifier\n<!-- verify:v1 verdict=CLEAN head=${HEAD} base=${BASE} blocking=0 nonblocking=0 outstanding=0 scope=delta reviewer=claude-code session=- waiting_on=none -->`
  const c = classifyPr(pr({ comments: [verify(OLD, 'CLEAN'), { login: 'agent-bot', body }] }), ctx())
  assert.equal(c.review.verdictAtHead, 'CLEAN')
  assert.equal(c.review.verdictDetail.scope, 'delta')
  assert.equal(c.review.staleVerdict, false)
})

test('a verifier header alone does not let your account post a carry-over record', () => {
  const body = `**Verify ${HEAD.slice(0, 8)}: CLEAN**\n\n**Approval carries over: \`${OLD.slice(0, 8)}\` → \`${HEAD.slice(0, 8)}\`** · me\n<!-- approval-carryover:v1 approved=${OLD} head=${HEAD} -->`
  const c = classifyPr(pr({ opinions: [approval(OLD)], comments: [{ login: 'owner-human', body }] }), ctx())
  assert.equal(c.review.approvalCarried, false)
})

test('verdict detail comes from the newest marker by posting time, across comments and reviews', () => {
  const BASE = '0123456789abcdef0123456789abcdef01234567'
  const body = (wait) =>
    `**Verify ${HEAD.slice(0, 8)}: CLEAN** · v\n<!-- verify:v1 verdict=CLEAN head=${HEAD} base=${BASE} blocking=0 nonblocking=0 outstanding=0 scope=full reviewer=codex session=- waiting_on=${wait} -->`
  const p = pr({
    comments: [{ login: 'agent-bot', body: body('none'), at: '2026-12-10T13:00:00Z' }],
    reviews: [{ login: 'agent-bot', state: 'COMMENTED', body: body('ci'), commit: HEAD, at: '2026-12-10T11:00:00Z' }],
  })
  assert.deepEqual(classifyPr(p, ctx()).review.verdictDetail.waitingOn, [])
})

test('a newer Linear marker wins over an older PR-side one', () => {
  const BASE = '0123456789abcdef0123456789abcdef01234567'
  const body = (wait) =>
    `**Verify ${HEAD.slice(0, 8)}: CLEAN** · v\n<!-- verify:v1 verdict=CLEAN head=${HEAD} base=${BASE} blocking=0 nonblocking=0 outstanding=0 scope=full reviewer=codex session=- waiting_on=${wait} -->`
  const issues = new Map([['ABC-1', { priority: 2, comments: [{ body: body('none'), at: '2026-12-10T13:00:00Z' }] }]])
  const p = pr({ links: ['ABC-1'], comments: [{ login: 'agent-bot', body: body('ci'), at: '2026-12-10T11:00:00Z' }] })
  assert.deepEqual(classifyPr(p, ctx({ issues })).review.verdictDetail.waitingOn, [])
})

test('a hidden (superseded) verdict does not count', () => {
  const hiddenClean = { ...verify(HEAD, 'CLEAN'), hidden: true }
  const c = classifyPr(pr({ reviews: [hiddenClean, { ...verify(HEAD, 'FINDINGS'), commit: HEAD }] }), ctx())
  assert.equal(c.review.verdictAtHead, 'FINDINGS')
  const only = classifyPr(pr({ comments: [hiddenClean] }), ctx())
  assert.equal(only.review.verdictAtHead, null)
})

test('verifier findings settled in their threads', () => {
  const finding = (blocking, n) =>
    `**[high] [${blocking ? 'blocking' : 'nonblocking'}]** x.\n<!-- verify-finding:v1 head=${HEAD} n=${n} severity=high blocking=${blocking} reviewer=codex session=- -->`
  const confirmed = 'Confirmed at `a1b2c3d4`: fixed.\n\n<sub>Codex verifier · re-verify `a1b2c3d4` of finding 1</sub>'
  const thread = (body, over = {}, replies = []) => ({
    resolved: false,
    resolvedBy: null,
    comments: [{ body, login: 'agent-bot' }, ...replies.map((r) => ({ body: r, login: 'agent-bot' }))],
    ...over,
  })
  const threads = [
    thread(finding(true, 1), { resolved: true, resolvedBy: 'agent-bot' }, [confirmed]),
    thread(finding(true, 2), { resolved: true, resolvedBy: 'owner-human' }),
    thread(finding(true, 3), { resolved: true, resolvedBy: 'agent-bot' }),
    thread(finding(true, 4)),
    thread(finding(false, 5)),
    thread(finding(false, 6), { resolved: true, resolvedBy: 'agent-bot' }),
    thread('CodeRabbit: unrelated'),
  ]
  const c = classifyPr(pr({ threads }), ctx())
  assert.deepEqual(c.review.verifierThreads, { blockingOpen: 2, blockingSettled: 2, nonblockingOpen: 1 })
  assert.equal(classifyPr(pr({ threads: [thread('plain')] }), ctx()).review.verifierThreads, null)
  assert.equal(classifyPr(pr(), ctx()).review.verifierThreads, null)
  const noLogin = classifyPr(pr({ threads: [thread(finding(true, 1), { resolved: true })] }), ctx({ login: '' }))
  assert.equal(noLogin.review.verifierThreads.blockingOpen, 1, 'a resolved thread with no known login stays open')
  // An unsettled blocking thread keeps a CLEAN PR with the agents; settling it hands the PR back.
  const clean = { comments: [verify(HEAD, 'CLEAN')], ci: { status: 'success', failing: [] } }
  const open = classifyPr(pr({ ...clean, threads: [thread(finding(true, 1))] }), ctx())
  assert.equal(open.bucket, 'needsFix')
  assert.ok(open.reasons.includes('1 blocking verifier thread not settled'))
  const two = classifyPr(pr({ ...clean, threads: [thread(finding(true, 1)), thread(finding(true, 2))] }), ctx())
  assert.ok(two.reasons.includes('2 blocking verifier threads not settled'))
  const settled = classifyPr(pr({ ...clean, threads: [thread(finding(true, 1), {}, [confirmed])] }), ctx())
  assert.notEqual(settled.bucket, 'needsFix')
  // A "Confirmed at" reply counts only from an agent login, not from anyone who copies its format.
  const stranger = thread(finding(true, 1))
  stranger.comments.push({ body: confirmed, login: 'someone-else' })
  assert.equal(classifyPr(pr({ ...clean, threads: [stranger] }), ctx()).bucket, 'needsFix')
})

test('approved, reviewed and green at head but not merged is stalled', async () => {
  const { idleFor, lastActivity } = await import('../lib/classify.mjs')
  const now = Date.parse('2026-12-10T12:00:00Z')
  const base = {
    opinions: [approval(HEAD)],
    headCommittedAt: '2026-12-05T10:00:00Z',
    comments: [{ ...verify(HEAD, 'CLEAN'), at: '2026-12-06T09:00:00Z' }],
  }
  const c = classifyPr(pr(base), ctx({ now }))
  assert.equal(c.bucket, 'stalled')
  assert.deepEqual(c.reasons, ['approved, reviewed and green at head; not merged', 'no activity for 4d'])
  // A CodeRabbit review counts as the independent review, and no CI at all counts as finished.
  const bot = { login: 'coderabbitai', state: 'COMMENTED', body: '', commit: HEAD, at: '2026-12-10T10:00:00Z' }
  const viaBot = classifyPr(
    pr({ ...base, comments: [], reviews: [bot], ci: { status: 'none', failing: [] } }),
    ctx({ now }),
  )
  assert.equal(viaBot.bucket, 'stalled')
  assert.ok(viaBot.reasons.includes('no activity for 2h'))
  // An approved, reviewed draft is stuck too: only marking it ready is left.
  assert.deepEqual(
    classifyPr(pr({ ...base, isDraft: true }), ctx({ now })).reasons[0],
    'approved and reviewed at head, but still a draft',
  )

  // Not stalled: CI still running, approval on an older commit, findings, a conflict, or no review.
  assert.equal(classifyPr(pr({ ...base, ci: { status: 'pending', failing: [] } }), ctx({ now })).bucket, 'waiting')
  assert.notEqual(classifyPr(pr({ ...base, opinions: [approval(OLD)] }), ctx({ now })).bucket, 'stalled')
  assert.equal(classifyPr(pr({ ...base, comments: [verify(HEAD, 'FINDINGS')] }), ctx({ now })).bucket, 'needsFix')
  assert.equal(classifyPr(pr({ ...base, mergeable: 'CONFLICTING' }), ctx({ now })).bucket, 'needsFix')
  assert.equal(classifyPr(pr({ ...base, comments: [] }), ctx({ now })).bucket, 'needsReview')
  // A draft whose CI failed isn't green, even though its failures don't go to the agents yet.
  const failing = { status: 'failure', failing: ['build'] }
  assert.equal(classifyPr(pr({ ...base, isDraft: true, ci: failing }), ctx({ now })).bucket, 'waiting')
  // Anyone else whose standing opinion at head requests changes keeps it out: a review bot, an agent, a person.
  for (const login of ['coderabbitai', 'agent-bot', 'co-reviewer']) {
    const asks = { login, state: 'CHANGES_REQUESTED', commit: HEAD }
    const held = classifyPr(pr({ ...base, opinions: [approval(HEAD), asks] }), ctx({ now }))
    assert.equal(held.bucket, 'waiting')
    assert.deepEqual(held.reasons, [`changes requested by ${login}`])
  }
  // New commits don't clear a change request on GitHub, so one on an older commit still holds it.
  const oldAsk = { login: 'co-reviewer', state: 'CHANGES_REQUESTED', commit: OLD }
  assert.equal(classifyPr(pr({ ...base, opinions: [approval(HEAD), oldAsk] }), ctx({ now })).bucket, 'waiting')
  // A request the reviewer replaced with an approval doesn't.
  const nowOk = { login: 'co-reviewer', state: 'APPROVED', commit: HEAD }
  assert.equal(classifyPr(pr({ ...base, opinions: [approval(HEAD), nowOk] }), ctx({ now })).bucket, 'stalled')
  // A verifier marker naming a hold the queue can't check itself keeps it out; approval and CI gates don't.
  const BASE = '0123456789abcdef0123456789abcdef01234567'
  const marked = (wait) => ({
    login: 'agent-bot',
    at: '2026-12-06T09:00:00Z',
    body: `**Verify ${HEAD.slice(0, 8)}: CLEAN** · v\n<!-- verify:v1 verdict=CLEAN head=${HEAD} base=${BASE} blocking=0 nonblocking=0 outstanding=0 scope=full reviewer=codex session=- waiting_on=${wait} -->`,
  })
  const onHold = classifyPr(pr({ ...base, comments: [marked('hold,parent')] }), ctx({ now }))
  assert.equal(onHold.bucket, 'waiting')
  assert.deepEqual(onHold.reasons, ['verifier says it waits on hold, parent'])
  assert.equal(classifyPr(pr({ ...base, comments: [marked('daniel-approval,ci')] }), ctx({ now })).bucket, 'stalled')
  // Snoozing hides it until the next commit.
  const p = pr(base)
  assert.equal(classifyPr(p, ctx({ now, snoozes: { [p.key]: HEAD } })).bucket, 'snoozed')

  assert.equal(idleFor(null, now), null)
  assert.equal(idleFor('2026-12-10T11:30:00Z', now), 'under an hour')
  assert.equal(idleFor('2026-12-08T13:00:00Z', now), '47h')
  assert.equal(
    lastActivity({ headCommittedAt: null, comments: [{ at: '2026-12-01T00:00:00Z' }, {}], reviews: [] }),
    '2026-12-01T00:00:00Z',
  )
})
