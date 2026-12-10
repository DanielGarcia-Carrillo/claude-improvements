import assert from 'node:assert/strict'
import { test } from 'node:test'

import { assemble } from '../lib/build.mjs'
import { fetchLinear } from '../lib/linear.mjs'
import { cfg, HEAD, pr } from './fixtures.mjs'

// A fake Linear API: the open-issue pages carry attachments but no comments, as the real query
// does; the detail query carries the comments. It records which keys were asked for in detail.
function fakeLinear(records) {
  const detailed = []
  const linear = async (query, variables = {}) => {
    if (variables.teams)
      return {
        data: {
          issues: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: records.filter((r) => r.open).map(({ comments: _comments, ...rest }) => rest),
          },
        },
      }
    const data = {}
    for (const [, alias, key] of query.matchAll(/(i\d+): issue\(id: "([^"]+)"\)/g)) {
      detailed.push(key)
      const r = records.find((x) => x.identifier === key)
      data[alias] = r || null
    }
    return { data }
  }
  return { linear, detailed }
}

const issue = (identifier, over = {}) => ({
  identifier,
  title: `Work ${identifier}`,
  url: `https://linear.example/${identifier}`,
  priority: 2,
  state: { name: 'In Progress', type: 'started' },
  attachments: { nodes: [] },
  comments: { nodes: [] },
  open: true,
  ...over,
})

test('issues linked to a PR only by a Linear attachment get detail, so their verdicts count', async () => {
  const p = pr({
    key: 'owner-human/app#7',
    number: 7,
    url: 'https://github.com/owner-human/app/pull/7',
    title: 'No key in the text',
  })
  const { linear, detailed } = fakeLinear([
    issue('ABC-1', {
      attachments: { nodes: [{ url: 'https://github.com/Owner-Human/app/pull/7' }] },
      comments: { nodes: [{ body: `**Verify ${HEAD.slice(0, 8)}: CLEAN** · verifier-1\n\nBranch …` }] },
    }),
    // Attached to a PR that isn't open (not fetched): no detail needed.
    issue('ABC-2', { attachments: { nodes: [{ url: 'https://github.com/owner-human/app/pull/99' }] } }),
    issue('ABC-3'),
  ])

  const linearIssues = await fetchLinear(linear, ['ABC'], [], [p.key])
  assert.deepEqual(detailed, ['ABC-1'])
  assert.equal(linearIssues.get('ABC-1').comments.length, 1)

  const snap = assemble({ cfg, prs: [p], linearIssues, refs: new Map(), sessions: {} })
  const row = snap.prs[0]
  assert.deepEqual(row.links, ['ABC-1'])
  assert.equal(row.review.verdictAtHead, 'CLEAN')
})

test('keys named in PR text are fetched once, not again for their attachments', async () => {
  const p = pr({ title: 'Fix it (ABC-1)' })
  const { linear, detailed } = fakeLinear([
    issue('ABC-1', { attachments: { nodes: [{ url: p.url }] } }),
    // A completed issue named in the text isn't among the open pages but still gets detail.
    issue('ABC-4', { open: false, state: { name: 'Done', type: 'completed' } }),
  ])
  const linearIssues = await fetchLinear(linear, ['ABC'], ['ABC-1', 'ABC-4', 'ABC-1'], [p.key])
  assert.deepEqual(detailed.toSorted(), ['ABC-1', 'ABC-4'])
  assert.equal(linearIssues.get('ABC-4').stateType, 'completed')
})
