// The network layer with fake GitHub and Linear clients. Names and numbers are made up.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { fetchInputs } from '../lib/build.mjs'
import { ciStatus } from '../lib/ci.mjs'
import { completeThreads, filterCi, makeGh, mapLimit, normalizePr, resolveRefs, searchPrs } from '../lib/github.mjs'
import { fetchLinear, makeLinear } from '../lib/linear.mjs'

const NOW = Date.parse('2026-12-09T12:00:00Z')

const checkRun = (
  name,
  {
    wf = 1,
    runId = 10,
    created = '2026-12-09T10:00:00Z',
    status = 'COMPLETED',
    conclusion = 'SUCCESS',
    started = created,
  } = {},
) => ({
  __typename: 'CheckRun',
  name,
  status,
  conclusion,
  startedAt: started,
  checkSuite: { workflowRun: { databaseId: runId, createdAt: created, workflow: { databaseId: wf, name: `wf${wf}` } } },
})
const withChecks = (contexts, readyAt) => ({
  timelineItems: { nodes: readyAt ? [{ createdAt: readyAt }] : [] },
  commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: contexts } } } }] },
})

test('ciStatus: no checks, success, pending and failure', () => {
  assert.deepEqual(ciStatus(withChecks([]), NOW), { status: 'none', failing: [] })
  assert.deepEqual(ciStatus(withChecks([checkRun('build')]), NOW), { status: 'success', failing: [] })
  assert.equal(
    ciStatus(withChecks([checkRun('build', { status: 'IN_PROGRESS', conclusion: null })]), NOW).status,
    'pending',
  )
  assert.deepEqual(ciStatus(withChecks([checkRun('build'), checkRun('test', { conclusion: 'FAILURE' })]), NOW), {
    status: 'failure',
    failing: ['test'],
  })
})

test('ciStatus: only the newest run of a workflow counts', () => {
  const old = checkRun('build', { runId: 10, created: '2026-12-09T09:00:00Z', conclusion: 'FAILURE' })
  const rerun = checkRun('build', { runId: 11, created: '2026-12-09T10:00:00Z' })
  assert.equal(ciStatus(withChecks([old, rerun]), NOW).status, 'success')
  // Same creation time: the higher run id wins.
  const twin = checkRun('build', { runId: 12, created: '2026-12-09T10:00:00Z', conclusion: 'FAILURE' })
  assert.equal(ciStatus(withChecks([old, rerun, twin]), NOW).status, 'failure')
})

test('ciStatus: draft-phase runs read as pending right after the PR is marked ready', () => {
  const draftRun = checkRun('build', { created: '2026-12-09T11:40:00Z' })
  assert.equal(ciStatus(withChecks([draftRun], '2026-12-09T11:55:00Z'), NOW).status, 'pending')
  assert.equal(ciStatus(withChecks([draftRun], '2026-12-09T11:00:00Z'), NOW).status, 'success')
})

test('ciStatus: failed commit statuses count, pending ones do not', () => {
  const status = (state) => ({ __typename: 'StatusContext', context: 'visual', state })
  assert.equal(ciStatus(withChecks([checkRun('build'), status('PENDING')]), NOW).status, 'success')
  assert.deepEqual(ciStatus(withChecks([checkRun('build'), status('ERROR')]), NOW).failing, ['visual'])
})

test('filterCi drops ignored checks, by name or by repo:name', () => {
  const ci = { status: 'failure', failing: ['lint', 'deploy'] }
  assert.deepEqual(filterCi(ci, ['lint'], 'o/r'), { status: 'failure', failing: ['deploy'] })
  assert.deepEqual(filterCi(ci, ['lint', 'O/R:deploy'], 'o/r'), { status: 'success', failing: [] })
  assert.equal(filterCi(ci, [], 'o/r'), ci)
})

test('mapLimit keeps the order and the concurrency limit', async () => {
  let inFlight = 0
  let peak = 0
  const out = await mapLimit([5, 1, 3, 2], 2, async (n, i) => {
    inFlight++
    peak = Math.max(peak, inFlight)
    await new Promise((r) => setTimeout(r, n))
    inFlight--
    return `${i}:${n}`
  })
  assert.deepEqual(out, ['0:5', '1:1', '2:3', '3:2'])
  assert.equal(peak, 2)
  assert.deepEqual(await mapLimit([], 4, () => 1), [])
})

const rawPr = (n, over = {}) => ({
  id: `PR_${n}`,
  number: n,
  title: `PR ${n}`,
  body: null,
  url: `https://github.com/owner-human/app/pull/${n}`,
  isDraft: false,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-02T00:00:00Z',
  mergeable: 'MERGEABLE',
  headRefOid: 'abc123',
  headRefName: `feat/${n}`,
  baseRefName: 'main',
  isCrossRepository: false,
  author: { __typename: 'Bot', login: 'agent-bot[bot]' },
  repository: { name: 'app', owner: { login: 'owner-human' } },
  labels: { nodes: [{ name: 'bug' }] },
  reviewRequests: { nodes: [{ requestedReviewer: { login: 'owner-human' } }, { requestedReviewer: null }] },
  latestOpinionatedReviews: {
    nodes: [{ state: 'APPROVED', author: { login: 'owner-human' }, commit: { oid: 'abc123' } }],
  },
  reviews: {
    nodes: [
      {
        state: 'COMMENTED',
        body: '',
        submittedAt: '2026-12-02T01:00:00Z',
        author: { login: 'r' },
        commit: { oid: 'abc123' },
        comments: { nodes: [{ body: 'inline' }] },
      },
    ],
  },
  comments: { nodes: [{ body: null, createdAt: '2026-12-02T02:00:00Z', author: { login: 'c' } }] },
  timelineItems: { nodes: [] },
  commits: {
    nodes: [{ commit: { committedDate: '2026-12-01T23:00:00Z', statusCheckRollup: { contexts: { nodes: [] } } } }],
  },
  ...over,
})

test('normalizePr flattens the GraphQL shape', () => {
  const pr = normalizePr(rawPr(7), { now: NOW })
  assert.equal(pr.key, 'owner-human/app#7')
  assert.equal(pr.author, 'agent-bot')
  assert.equal(pr.authorIsBot, true)
  assert.equal(pr.body, '')
  assert.deepEqual(pr.requested, ['owner-human'])
  assert.deepEqual(pr.opinions, [{ state: 'APPROVED', login: 'owner-human', commit: 'abc123' }])
  assert.equal(pr.reviews[0].body, 'inline', 'an inline-only review takes its first comment as the body')
  assert.deepEqual(pr.comments, [{ body: '', login: 'c', at: '2026-12-02T02:00:00Z' }])
  const hidden = normalizePr(
    rawPr(8, {
      reviews: { nodes: [{ state: 'COMMENTED', body: 'r', isMinimized: true, author: { login: 'r' } }] },
      comments: { nodes: [{ body: 'c', isMinimized: true, author: { login: 'c' } }] },
    }),
    { now: NOW },
  )
  assert.equal(hidden.reviews[0].hidden, true, 'a minimized review is marked hidden')
  const c = (body, login) => ({ body, author: login ? { login } : null })
  const threaded = normalizePr(
    rawPr(9, {
      reviewThreads: {
        nodes: [
          {
            isResolved: true,
            resolvedBy: { login: 'owner-human' },
            root: { nodes: [c('f', 'agent')] },
            replies: { pageInfo: { hasPreviousPage: false }, nodes: [c('f', 'agent'), c(null, null)] },
          },
          { isResolved: false, resolvedBy: null, root: null, replies: null },
          // The newest replies don't reach the root: the root goes in front of them.
          {
            isResolved: false,
            root: { nodes: [c('root', 'agent')] },
            replies: { pageInfo: { hasPreviousPage: true }, nodes: [c('newest', 'x')] },
          },
          // Older replies fetched in full fill the gap, root first.
          {
            isResolved: false,
            root: { nodes: [c('root', 'agent')] },
            replies: { pageInfo: { hasPreviousPage: true }, nodes: [c('newest', 'x')] },
            older: [c('root', 'agent'), c('middle', 'y')],
            complete: true,
          },
        ],
      },
    }),
    { now: NOW },
  )
  assert.deepEqual(
    threaded.threads.map((t) => [t.resolved, t.resolvedBy, t.comments.map((x) => x.body)]),
    [
      [true, 'owner-human', ['f', '']],
      [false, null, []],
      [false, null, ['root', 'newest']],
      [false, null, ['root', 'middle', 'newest']],
    ],
  )
  assert.equal(threaded.threads[0].comments[1].login, undefined)
  assert.deepEqual(normalizePr(rawPr(10), { now: NOW }).threads, [])
  assert.equal(hidden.comments[0].hidden, true, 'a minimized comment is marked hidden')
  assert.equal(pr.headCommittedAt, '2026-12-01T23:00:00Z')
  assert.deepEqual(pr.ci, { status: 'none', failing: [] })

  const bare = normalizePr(
    rawPr(8, {
      author: null,
      labels: null,
      reviewRequests: null,
      latestOpinionatedReviews: null,
      reviews: null,
      comments: null,
      commits: null,
      isCrossRepository: true,
    }),
    { now: NOW },
  )
  assert.equal(bare.author, 'ghost')
  assert.equal(bare.crossRepo, true)
  assert.equal(bare.headCommittedAt, null)
  assert.deepEqual([bare.labels, bare.requested, bare.reviews, bare.comments], [[], [], [], []])
})

const searchCfg = {
  githubLogin: 'owner-human',
  extraSearches: ['is:pr is:open repo:other/lib'],
  ignoreAuthors: ['Noisy'],
  ignoreRepos: ['owner-human/archive'],
  ignoreChecks: [],
}

// A fake `gh` that pages search results and answers id lookups from `prs`.
function fakeGh(prs, pages) {
  const calls = []
  const gh = async (query, variables = {}) => {
    calls.push({ query, variables })
    if (query.includes('search(')) {
      const page = pages[variables.q]?.[variables.after ?? 'first'] ?? { ids: [], next: null }
      return {
        data: {
          search: {
            pageInfo: { hasNextPage: Boolean(page.next), endCursor: page.next },
            nodes: page.ids.map((id) => (id ? { id } : null)),
          },
        },
      }
    }
    return { data: { nodes: variables.ids.map((id) => prs.get(id) ?? null) } }
  }
  return { gh, calls }
}

test('searchPrs pages each search, dedupes ids and drops ignored authors and repos', async () => {
  const prs = new Map([
    ['PR_1', rawPr(1)],
    ['PR_2', rawPr(2, { author: { __typename: 'User', login: 'noisy' } })],
    ['PR_3', rawPr(3, { repository: { name: 'archive', owner: { login: 'owner-human' } } })],
    ['PR_4', rawPr(4, { repository: { name: 'lib', owner: { login: 'other' } } })],
    ['PR_5', { id: 'PR_5' }], // not a PR any more: no url
  ])
  const own = 'is:pr is:open archived:false user:owner-human'
  const { gh, calls } = fakeGh(prs, {
    [own]: { first: { ids: ['PR_1', 'PR_2', null], next: 'c1' }, c1: { ids: ['PR_3', 'PR_5'], next: null } },
    'is:pr is:open repo:other/lib': { first: { ids: ['PR_4', 'PR_1'], next: null } },
  })
  const out = await searchPrs(gh, searchCfg)
  assert.deepEqual(out.map((p) => p.key).toSorted(), ['other/lib#4', 'owner-human/app#1'])
  assert.equal(
    calls.filter((c) => c.query.includes('search(')).length,
    4,
    'two pages, plus one page each for the other searches',
  )
})

test('resolveRefs tells issues from PRs and retries without project fields', async () => {
  const queries = []
  const gh = async (query) => {
    queries.push(query)
    if (query.includes('projectItems')) throw new Error('no project scope')
    return {
      data: {
        r0: {
          issueOrPullRequest: {
            __typename: 'Issue',
            number: 3,
            title: 'Bug',
            url: 'https://github.com/owner-human/app/issues/3',
            state: 'OPEN',
            labels: { nodes: [{ name: 'P1' }] },
            milestone: { title: 'v1', dueOn: '2026-12-31T00:00:00Z' },
            repository: { name: 'app' },
          },
        },
        r1: { issueOrPullRequest: { __typename: 'PullRequest', number: 4, title: 'Fix', url: 'u', state: 'OPEN' } },
        r2: null,
      },
    }
  }
  const refs = [
    { owner: 'owner-human', repo: 'app', number: 3 },
    { owner: 'Owner-Human', repo: 'App', number: 3 }, // same reference, other case
    { owner: 'owner-human', repo: 'app', number: 4 },
    { owner: 'owner-human', repo: 'gone', number: 9 },
  ]
  const out = await resolveRefs(gh, refs)
  assert.equal(queries.length, 2)
  assert.deepEqual(out.get('owner-human/app#3'), {
    type: 'Issue',
    title: 'Bug',
    url: 'https://github.com/owner-human/app/issues/3',
    state: 'OPEN',
    labels: ['P1'],
    milestone: { name: 'v1', targetDate: '2026-12-31', sortOrder: null },
    project: 'app',
    projectPriority: null,
  })
  assert.equal(out.get('owner-human/app#4').type, 'PullRequest')
  assert.equal(out.has('owner-human/gone#9'), false)
})

test('makeLinear sends the key and surfaces errors', async () => {
  const sent = []
  const reply = (status, json) => async (url, init) => {
    sent.push({ url, init })
    return { ok: status < 400, status, json: async () => json }
  }
  const ok = makeLinear('lin_key', reply(200, { data: { viewer: { id: 1 } } }))
  assert.deepEqual(await ok('{ viewer { id } }'), { data: { viewer: { id: 1 } } })
  assert.equal(sent[0].url, 'https://api.linear.app/graphql')
  assert.equal(sent[0].init.headers.authorization, 'lin_key')

  await assert.rejects(
    makeLinear('k', reply(401, { errors: [{ message: 'bad key' }] }))('{}'),
    /Linear HTTP 401: "bad key"/,
  )
  await assert.rejects(makeLinear('k', reply(200, { errors: [{ message: 'bad field' }] }))('{}'), /Linear: "bad field"/)
  const notJson = async () => ({ ok: false, status: 502, json: async () => Promise.reject(new Error('html')) })
  await assert.rejects(makeLinear('k', notJson)('{}'), /Linear HTTP 502/)
})

test('fetchLinear retries a batch key by key when one key makes Linear answer data: null', async () => {
  const queries = []
  // The real API's shape: one unresolved key nulls the whole response and adds an error.
  const fakeFetch = async (_url, init) => {
    const { query } = JSON.parse(init.body)
    queries.push(query)
    if (query.includes('issues(')) return reply({ data: { issues: { pageInfo: { hasNextPage: false }, nodes: [] } } })
    if (query.includes('"ABC-404"'))
      return reply({ data: null, errors: [{ message: 'Entity not found: Issue', path: ['i1'] }] })
    const data = {}
    for (const [, alias, key] of query.matchAll(/(i\d+): issue\(id: "([^"]+)"\)/g)) data[alias] = linIssue(key)
    return reply({ data })
  }
  const reply = (json) => ({ ok: true, status: 200, json: async () => json })
  const out = await fetchLinear(makeLinear('k', fakeFetch), ['ABC'], ['ABC-1', 'ABC-404', 'ABC-2'])
  assert.deepEqual([...out.keys()].toSorted(), ['ABC-1', 'ABC-2'])
  // The open pages, the failed batch, then one request per key.
  assert.equal(queries.length, 5)
})

test('fetchLinear leaves out a lone key that fails, without a retry', async () => {
  let detailCalls = 0
  const linear = async (query) => {
    if (query.includes('issues(')) return { data: { issues: { pageInfo: { hasNextPage: false }, nodes: [] } } }
    detailCalls++
    throw new Error('Linear: "Entity not found"')
  }
  assert.equal((await fetchLinear(linear, ['ABC'], ['ABC-404'])).size, 0)
  assert.equal(detailCalls, 1)
})

test('makeGh reports a gh that exits without reading its input, instead of crashing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-queue-gh-'))
  try {
    const ghPath = path.join(dir, 'gh')
    fs.writeFileSync(ghPath, `#!${process.execPath}\nprocess.exit(3)\n`, { mode: 0o755 })
    // Far more than a pipe buffer, so the write is still going when gh is gone.
    await assert.rejects(makeGh({ ghPath, ghEnv: {} })('x'.repeat(4 * 1024 * 1024)), /gh exited 3/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

const linIssue = (id, over = {}) => ({
  identifier: id,
  title: `Issue ${id}`,
  url: `https://linear.app/x/issue/${id}`,
  priority: 2,
  state: { name: 'Todo', type: 'unstarted' },
  ...over,
})

test('fetchLinear pages open issues and lets detail records win', async () => {
  const calls = []
  const linear = async (query, variables = {}) => {
    calls.push(variables)
    if (query.includes('issues(')) {
      if (!variables.after)
        return {
          data: {
            issues: {
              pageInfo: { hasNextPage: true, endCursor: 'p2' },
              nodes: [linIssue('ABC-1'), linIssue('ABC-2', { priority: 0 })],
            },
          },
        }
      return { data: { issues: { pageInfo: { hasNextPage: false }, nodes: [linIssue('ABC-3')] } } }
    }
    return {
      data: {
        i0: linIssue('ABC-1', {
          parent: { identifier: 'ABC-9' },
          children: { nodes: [{ identifier: 'ABC-4' }] },
          relations: {
            nodes: [
              { type: 'blocks', relatedIssue: { identifier: 'ABC-2' } },
              { type: 'related', relatedIssue: null },
            ],
          },
          comments: {
            nodes: [{ body: '**Verify abc1234: CLEAN**', createdAt: '2026-12-02T01:00:00Z' }, { body: null }],
          },
          project: { name: 'Proj' },
          projectMilestone: { name: 'M1', targetDate: null, sortOrder: 3 },
        }),
        i1: null,
      },
    }
  }
  const out = await fetchLinear(linear, ['ABC'], ['ABC-1', 'ABC-1', 'ABC-7'])
  assert.deepEqual([...out.keys()].toSorted(), ['ABC-1', 'ABC-2', 'ABC-3'])
  const one = out.get('ABC-1')
  assert.equal(one.parent, 'ABC-9')
  assert.deepEqual(one.children, ['ABC-4'])
  assert.deepEqual(one.relations, [{ type: 'blocks', id: 'ABC-2' }])
  assert.deepEqual(one.comments, [
    { body: '**Verify abc1234: CLEAN**', at: '2026-12-02T01:00:00Z' },
    { body: '', at: null },
  ])
  assert.deepEqual(one.milestone, { name: 'M1', targetDate: null, sortOrder: 3 })
  assert.equal(out.get('ABC-2').priority, 0)
  assert.equal(out.get('ABC-2').milestone, null)
})

const inputsCfg = {
  ...searchCfg,
  extraSearches: [],
  refOwners: ['owner-human'],
  linearTeams: ['ABC'],
  linearKeychainService: 'TEST_KEY',
  desktopSessionsDir: '/nonexistent/pr-queue-test',
  codexIndex: '/nonexistent/pr-queue-test.jsonl',
  prWatchSubsDir: '/nonexistent/pr-queue-test',
}

test('fetchInputs gathers PRs, references and Linear issues, and warns on failures', async () => {
  const prs = new Map([['PR_1', rawPr(1, { body: 'Fixes #3 and ABC-1' })]])
  const own = 'is:pr is:open archived:false user:owner-human'
  const { gh } = fakeGh(prs, { [own]: { first: { ids: ['PR_1'], next: null } } })
  const ghWithRefs = async (query, variables) => {
    if (query.includes('issueOrPullRequest')) throw new Error('rate limited')
    return gh(query, variables)
  }
  const linear = async () => {
    throw new Error('offline')
  }
  const out = await fetchInputs(inputsCfg, { gh: ghWithRefs, linear })
  assert.deepEqual(
    out.prs.map((p) => p.key),
    ['owner-human/app#1'],
  )
  assert.equal(out.refs.size, 0)
  assert.equal(out.linearIssues.size, 0)
  assert.deepEqual(out.warnings.toSorted(), [
    'GitHub references not resolved: rate limited',
    'Linear unavailable: offline',
  ])
  assert.deepEqual(out.sessions.subs, [])

  const noKey = await fetchInputs(inputsCfg, { gh, linear: null })
  assert.match(noKey.warnings.join('\n'), /No Linear key in keychain item "TEST_KEY"/)
  const noTeams = await fetchInputs({ ...inputsCfg, linearTeams: [] }, { gh, linear: null })
  assert.match(noTeams.warnings.join('\n'), /No linearTeams configured/)
})

test('completeThreads pages older threads and only the replies that could settle a blocker', async () => {
  const HEAD40 = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
  const finding = (blocking) =>
    `**[high]** x.\n<!-- verify-finding:v1 head=${HEAD40} n=1 severity=high blocking=${blocking} reviewer=codex session=- -->`
  const confirmed = 'Confirmed at `a1b2c3d4`: ok.\n<sub>Codex verifier · re-verify `a1b2c3d4` of finding 1</sub>'
  const thread = (id, rootBody, over = {}) => ({
    id,
    isResolved: false,
    root: { nodes: [{ body: rootBody }] },
    replies: { pageInfo: { hasPreviousPage: true, startCursor: `${id}-c` }, nodes: [{ body: 'newest' }] },
    ...over,
  })
  const raw = {
    id: 'PR_1',
    reviewThreads: {
      pageInfo: { hasPreviousPage: true, startCursor: 'p1' },
      nodes: [
        thread('T_open', finding(true)),
        thread('T_nonblocking', finding(false)),
        thread('T_resolved', finding(true), { isResolved: true }),
        thread('T_confirmed', finding(true), {
          replies: { pageInfo: { hasPreviousPage: true, startCursor: 'x' }, nodes: [{ body: confirmed }] },
        }),
        thread('T_plain', 'CodeRabbit says hi'),
      ],
    },
  }
  const calls = []
  const gh = async (query, vars) => {
    calls.push(vars)
    if (query.includes('PullRequestReviewThread')) {
      const first = vars.before === 'T_open-c'
      return {
        data: {
          node: {
            comments: first
              ? { pageInfo: { hasPreviousPage: true, startCursor: 'T_open-b' }, nodes: [{ body: 'middle' }] }
              : { pageInfo: { hasPreviousPage: false }, nodes: [{ body: finding(true) }] },
          },
        },
      }
    }
    const first = vars.before === 'p1'
    return {
      data: {
        node: {
          reviewThreads: first
            ? { pageInfo: { hasPreviousPage: true, startCursor: 'p0' }, nodes: [thread('T_old1', 'plain')] }
            : { pageInfo: { hasPreviousPage: false }, nodes: [thread('T_old0', 'plain')] },
        },
      },
    }
  }
  await completeThreads(gh, raw)
  assert.deepEqual(
    raw.reviewThreads.nodes.map((t) => t.id),
    ['T_old0', 'T_old1', 'T_open', 'T_nonblocking', 'T_resolved', 'T_confirmed', 'T_plain'],
  )
  const replyCalls = calls.filter((v) => String(v.id).startsWith('T_'))
  assert.deepEqual(
    replyCalls.map((v) => v.id),
    ['T_open', 'T_open'],
    'older replies only for the open blocking thread',
  )
  const open = raw.reviewThreads.nodes[2]
  assert.equal(open.complete, true)
  const pr = normalizePr({ ...rawPr(11), reviewThreads: raw.reviewThreads }, { now: NOW })
  assert.deepEqual(
    pr.threads[2].comments.map((x) => x.body),
    [finding(true), 'middle', 'newest'],
  )
  // A PR without threads, or a page the API drops, stops cleanly.
  await completeThreads(gh, {})
  const dropped = { id: 'PR_2', reviewThreads: { pageInfo: { hasPreviousPage: true, startCursor: 'z' }, nodes: [] } }
  await completeThreads(async () => ({ data: { node: null } }), dropped)
  assert.deepEqual(dropped.reviewThreads.nodes, [])
})
