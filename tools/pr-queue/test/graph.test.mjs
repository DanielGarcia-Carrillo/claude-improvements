import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { assemble } from '../lib/build.mjs'
import { stackEdges } from '../lib/graph.mjs'
import { readCodexIndex, readDesktopSessions, readPrWatchSubs } from '../lib/sessions.mjs'
import { cfg, HEAD, pr, verify } from './fixtures.mjs'

test('stack edges follow base and head branches within a repo', () => {
  const a = pr({ key: 'o/r#1', owner: 'o', repo: 'r', headRef: 'a', baseRef: 'main' })
  const b = pr({ key: 'o/r#2', owner: 'o', repo: 'r', headRef: 'b', baseRef: 'a' })
  const c = pr({ key: 'o/x#3', owner: 'o', repo: 'x', headRef: 'c', baseRef: 'a' })
  assert.deepEqual(stackEdges([a, b, c]), [{ from: 'o/r#1', to: 'o/r#2', kind: 'stack' }])
})

test('assemble links Linear keys, attachments and GitHub issues, and builds the graph', () => {
  const p1 = pr({ title: 'Feature (ABC-1)', body: 'Closes #7', comments: [verify(HEAD, 'CLEAN', 'fresh-v')] })
  const p2 = pr({
    key: 'owner-human/app#2',
    number: 2,
    url: 'https://github.com/owner-human/app/pull/2',
    headRef: 'b',
    baseRef: 'feat/thing',
    body: 'Follows #1',
  })
  const linearIssues = new Map([
    [
      'ABC-1',
      {
        kind: 'linear',
        id: 'ABC-1',
        title: 'Parent work',
        priority: 3,
        attachments: [],
        comments: [],
        relations: [{ type: 'blocks', id: 'ABC-2' }],
        children: [],
      },
    ],
    [
      'ABC-2',
      {
        kind: 'linear',
        id: 'ABC-2',
        title: 'Blocked work',
        priority: 2,
        attachments: ['https://github.com/owner-human/app/pull/2'],
        comments: [],
        relations: [],
        children: [],
      },
    ],
  ])
  const refs = new Map([
    [
      'owner-human/app#7',
      {
        type: 'Issue',
        title: 'Bug',
        url: 'https://github.com/owner-human/app/issues/7',
        state: 'OPEN',
        labels: ['P0'],
        projectPriority: null,
      },
    ],
    ['owner-human/app#1', { type: 'PullRequest', title: 'Feature', url: p1.url, state: 'OPEN' }],
  ])
  const sessions = {
    desktop: new Map([
      [
        'local_child',
        {
          id: 'local_child',
          title: 'Implementer',
          archived: false,
          prUrls: [p1.url],
          parent: 'local_root',
          forkedFrom: null,
        },
      ],
      [
        'local_root',
        { id: 'local_root', title: 'Orchestrator', archived: false, prUrls: [], parent: null, forkedFrom: null },
      ],
    ]),
    codex: new Map([['thread-1', { name: 'Codex reviewer' }]]),
    subs: [{ session: 'thread-1', owner: 'owner-human', repo: 'app', number: 2 }],
  }
  const snap = assemble({ cfg, prs: [p1, p2], linearIssues, refs, sessions, now: Date.parse('2026-12-09T00:00:00Z') })

  const r1 = snap.prs.find((p) => p.number === 1)
  const r2 = snap.prs.find((p) => p.number === 2)
  assert.deepEqual(r1.links.toSorted(), ['ABC-1', 'owner-human/app#7'])
  assert.equal(r1.rank, 1, 'the P0 GitHub issue outranks the Medium Linear issue')
  assert.deepEqual(r2.links, ['ABC-2'], 'linked through the Linear attachment')
  assert.equal(snap.prs[0].number, 1, 'sorted by rank')

  const kinds = (k) => snap.graph.edges.filter((e) => e.kind === k).map((e) => `${e.from}>${e.to}`)
  assert.deepEqual(kinds('stack'), ['pr:owner-human/app#1>pr:owner-human/app#2'])
  assert.deepEqual(kinds('refs'), [], "a stacked pair isn't also drawn as a mention")
  assert.deepEqual(kinds('blocks'), ['issue:ABC-1>issue:ABC-2'])
  assert.deepEqual(kinds('worked'), ['session:local_child>pr:owner-human/app#1'])
  assert.deepEqual(kinds('spawned'), ['session:local_root>session:local_child'])
  assert.deepEqual(kinds('watches'), ['session:thread-1>pr:owner-human/app#2'])
  assert.deepEqual(kinds('verified'), ['verifier:fresh-v>pr:owner-human/app#1'])
  assert.equal(snap.graph.nodes.find((n) => n.id === 'session:thread-1').label, 'Codex reviewer')

  // The Milestones view gets every open issue with the PRs linked to it.
  const task = (id) => snap.tasks.find((t) => t.id === id)
  assert.deepEqual(task('ABC-1').prs, ['owner-human/app#1'])
  assert.deepEqual(task('ABC-2').prs, ['owner-human/app#2'])
  assert.deepEqual(task('owner-human/app#7').prs, ['owner-human/app#1'])
})

test('tasks: closed issues are left out; project and milestone pass through', () => {
  const linearIssues = new Map([
    [
      'ABC-1',
      {
        kind: 'linear',
        id: 'ABC-1',
        stateType: 'started',
        priority: 2,
        project: 'P',
        milestone: { name: 'M1', targetDate: '2027-01-01', sortOrder: 1 },
      },
    ],
    ['ABC-2', { kind: 'linear', id: 'ABC-2', stateType: 'completed', priority: 2 }],
  ])
  const snap = assemble({ cfg, prs: [], linearIssues, refs: new Map(), sessions: {} })
  assert.deepEqual(
    snap.tasks.map((t) => [t.id, t.project, t.milestone?.name]),
    [['ABC-1', 'P', 'M1']],
  )
})

test('session stores: readers skip malformed files and missing paths', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-queue-'))
  fs.mkdirSync(path.join(dir, 'acct/org'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'acct/org/local_a.json'),
    JSON.stringify({
      sessionId: 'local_a',
      title: 'A',
      prs: [{ url: 'u' }, { url: 17 }],
      spawnedFrom: { sessionId: 'local_b' },
    }),
  )
  fs.writeFileSync(path.join(dir, 'acct/org/local_bad.json'), '{')
  const desktop = readDesktopSessions(dir)
  assert.deepEqual([...desktop.keys()], ['local_a'])
  assert.equal(desktop.get('local_a').parent, 'local_b')
  assert.deepEqual(desktop.get('local_a').prUrls, ['u']) // a non-string url is dropped

  fs.writeFileSync(path.join(dir, 'index.jsonl'), '{"id":"t1","thread_name":"One"}\n{"id":\n')
  assert.equal(readCodexIndex(path.join(dir, 'index.jsonl')).get('t1').name, 'One')

  fs.mkdirSync(path.join(dir, 'subs/s1'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'subs/s1/x.json'), JSON.stringify({ kind: 'pr', owner: 'o', repo: 'r', number: 3 }))
  fs.writeFileSync(path.join(dir, 'subs/s1/y.json'), JSON.stringify({ kind: 'repo', owner: 'o', repo: 'r' }))
  assert.deepEqual(readPrWatchSubs(path.join(dir, 'subs')), [{ session: 's1', owner: 'o', repo: 'r', number: 3 }])

  assert.equal(readDesktopSessions(path.join(dir, 'missing')).size, 0)
  assert.equal(readCodexIndex(path.join(dir, 'missing')).size, 0)
  fs.rmSync(dir, { recursive: true })
})

test('the LaunchAgent runs the copied app as a service and escapes its paths', async () => {
  const { plist, LABEL } = await import('../lib/install.mjs')
  const xml = plist({ node: '/opt/node/bin/node', script: '/Users/a&b/app/pr-queue.mjs', log: '/tmp/log' })
  assert.match(xml, new RegExp(`<string>${LABEL}</string>`))
  assert.match(
    xml,
    /<string>\/Users\/a&amp;b\/app\/pr-queue\.mjs<\/string>\s*<string>serve<\/string>\s*<string>--service<\/string>/,
  )
  assert.match(xml, /<key>KeepAlive<\/key>\s*<true\/>/)
})

test('stack parents: same-repo heads only, with case-sensitive branch names', () => {
  const fork = pr({ key: 'o/app#1', owner: 'o', repo: 'app', headRef: 'main', baseRef: 'main', crossRepo: true })
  const child = pr({ key: 'o/app#2', owner: 'o', repo: 'app', headRef: 'b', baseRef: 'main' })
  assert.deepEqual(stackEdges([fork, child]), [])
  const upper = pr({ key: 'o/app#3', owner: 'o', repo: 'App', headRef: 'Feature', baseRef: 'main' })
  const lower = pr({ key: 'o/app#4', owner: 'O', repo: 'app', headRef: 'x', baseRef: 'feature' })
  const real = pr({ key: 'o/app#5', owner: 'o', repo: 'app', headRef: 'y', baseRef: 'Feature' })
  assert.deepEqual(
    stackEdges([upper, lower, real]).map((e) => [e.from, e.to]),
    [['o/app#3', 'o/app#5']],
  )
})

test('the LaunchAgent carries a chosen port and the config overrides', async () => {
  const { plist } = await import('../lib/install.mjs')
  const xml = plist({ node: '/n', script: '/s', log: '/l', port: 4848, env: { PR_QUEUE_CONFIG: '/c/a&b.json' } })
  assert.match(xml, /<string>--port=4848<\/string>/)
  assert.match(xml, /<key>PR_QUEUE_CONFIG<\/key>\s*<string>\/c\/a&amp;b\.json<\/string>/)
  assert.doesNotMatch(plist({ node: '/n', script: '/s', log: '/l' }), /--port/)
})
