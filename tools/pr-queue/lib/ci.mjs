// CI state of a PR's head, from its statusCheckRollup.
// Ported from pr-watch's ciStatus() (~/.agents/skills/pr-watch/pr-watch.mjs), which exports no
// module. Keep the two in step: only the newest run of each workflow counts, and right after a
// PR is marked ready its draft-phase runs read as pending.

const READY_SETTLE = 10 * 60_000
const BAD_CONCLUSIONS = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'STARTUP_FAILURE', 'ACTION_REQUIRED'])
const wfKey = (w) => w.workflow?.databaseId ?? w.workflow?.name

export function ciStatus(pr, now = Date.now()) {
  const readyAt = pr.timelineItems?.nodes?.[0]?.createdAt || ''
  const contexts = pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes ?? []
  const runs = contexts.filter((c) => c.__typename === 'CheckRun')
  const newestRun = new Map()
  for (const c of runs) {
    const w = c.checkSuite?.workflowRun
    if (!w) continue
    const prev = newestRun.get(wfKey(w))
    if (!prev || w.createdAt > prev.createdAt || (w.createdAt === prev.createdAt && w.databaseId > prev.databaseId))
      newestRun.set(wfKey(w), w)
  }
  if (readyAt && now - Date.parse(readyAt) < READY_SETTLE && [...newestRun.values()].some((w) => w.createdAt < readyAt))
    return { status: 'pending', failing: [] }
  const latest = new Map()
  for (const c of runs) {
    const w = c.checkSuite?.workflowRun
    if (w && newestRun.get(wfKey(w))?.databaseId !== w.databaseId) continue
    const key = `run:${w ? wfKey(w) : ''}:${c.name}`
    const prev = latest.get(key)
    if (!prev || (c.startedAt || '') >= prev.t)
      latest.set(key, {
        t: c.startedAt || '',
        done: c.status === 'COMPLETED',
        bad: BAD_CONCLUSIONS.has(c.conclusion),
        name: c.name,
      })
  }
  for (const c of contexts) {
    // Pending commit statuses are often human gates (a visual sign-off), so only failures count.
    if (c.__typename === 'StatusContext' && (c.state === 'FAILURE' || c.state === 'ERROR'))
      latest.set(`status:${c.context}`, { done: true, bad: true, name: c.context })
  }
  const all = [...latest.values()]
  if (!all.length) return { status: 'none', failing: [] }
  if (all.some((c) => !c.done)) return { status: 'pending', failing: [] }
  const failing = all.filter((c) => c.bad).map((c) => c.name)
  return { status: failing.length ? 'failure' : 'success', failing }
}
