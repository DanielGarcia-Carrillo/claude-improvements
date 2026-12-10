import assert from 'node:assert/strict'
import { test } from 'node:test'

import { inheritPriorities } from '../lib/inherit.mjs'

const row = (n, over = {}) => ({
  key: `o/r#${n}`,
  owner: 'o',
  repo: 'r',
  number: n,
  headRef: `b${n}`,
  baseRef: 'main',
  links: [],
  rank: 6,
  ...over,
})
const issue = (priority, relations = [], stateType = 'started') => ({ kind: 'linear', priority, relations, stateType })

test('a stack base inherits the priority of a PR stacked above it, transitively', () => {
  const rows = [row(1), row(2, { baseRef: 'b1', rank: 4 }), row(3, { baseRef: 'b2', rank: 1 })]
  const out = inheritPriorities(rows, new Map())
  assert.equal(out.get('o/r#1').rank, 1)
  assert.deepEqual(out.get('o/r#1').inherited.steps, ['r#2 is stacked on r#1', 'r#3 is stacked on r#2'])
  assert.equal(out.get('o/r#1').inherited.from, 'r#3')
  assert.deepEqual(
    out.get('o/r#1').blocking.stacked.map((s) => s.label),
    ['r#2'],
  )
  assert.equal(out.get('o/r#1').blocking.downstream, 2)
  assert.equal(out.get('o/r#3').inherited, null, 'the top of the stack keeps its own rank')
})

test('a PR inherits through a chain of blocking issues and the PRs that implement them', () => {
  const issues = new Map([
    ['ABC-1', issue(4, [{ type: 'blocks', id: 'ABC-2' }])],
    ['ABC-2', issue(3, [{ type: 'blocks', id: 'ABC-3' }])],
    ['ABC-3', issue(0)],
    ['ABC-4', issue(1)],
  ])
  // ABC-3 has no priority itself, but its PR is stacked under nothing and links ABC-4 (Urgent).
  const rows = [row(1, { links: ['ABC-1'], rank: 4 }), row(2, { links: ['ABC-3', 'ABC-4'], rank: 1 })]
  const out = inheritPriorities(rows, issues)
  const r1 = out.get('o/r#1')
  assert.equal(r1.rank, 1)
  assert.deepEqual(r1.inherited.steps, ['ABC-1 blocks ABC-2', 'ABC-2 blocks ABC-3', 'r#2 implements ABC-3'])
  assert.deepEqual(
    r1.blocking.issues.map((i) => `${i.via}>${i.label}:${i.priority}`),
    ['ABC-1>ABC-2:Medium'],
  )
})

test("closed issues, related links and parents don't pass priority on", () => {
  const issues = new Map([
    [
      'ABC-1',
      issue(4, [
        { type: 'blocks', id: 'ABC-2' },
        { type: 'related', id: 'ABC-3' },
      ]),
    ],
    ['ABC-2', issue(1, [], 'completed')],
    ['ABC-3', issue(1)],
  ])
  const out = inheritPriorities([row(1, { links: ['ABC-1'], rank: 4 })], issues)
  assert.equal(out.get('o/r#1').rank, 4)
  assert.equal(out.get('o/r#1').inherited, null)
  assert.equal(out.get('o/r#1').blocking.downstream, 0)
})

test('cycles terminate, and a lower downstream priority never lowers a PR', () => {
  const issues = new Map([
    ['ABC-1', issue(2, [{ type: 'blocks', id: 'ABC-2' }])],
    ['ABC-2', issue(4, [{ type: 'blocks', id: 'ABC-1' }])],
  ])
  const out = inheritPriorities([row(1, { links: ['ABC-1'], rank: 2 })], issues)
  assert.equal(out.get('o/r#1').rank, 2)
  assert.equal(out.get('o/r#1').inherited, null)
  assert.equal(out.get('o/r#1').blocking.downstream, 2)
})
