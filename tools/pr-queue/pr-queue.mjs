#!/usr/bin/env node
// pr-queue: a local dashboard of open PRs that need you or any review, ranked by linked-issue
// priority and age, with a graph of issues, PRs and agent sessions.
//
//   node tools/pr-queue/pr-queue.mjs            serve on http://127.0.0.1:4747
//   node tools/pr-queue/pr-queue.mjs dump       fetch once and print a summary
//   node tools/pr-queue/pr-queue.mjs install    run it as a login service (macOS LaunchAgent)
//   node tools/pr-queue/pr-queue.mjs uninstall

import { BUCKETS } from './lib/classify.mjs'
import { loadConfig } from './lib/config.mjs'
import { install, uninstall, validPort } from './lib/install.mjs'
import { makeRefresher, serve } from './server.mjs'

const [cmd = 'serve', ...rest] = process.argv.slice(2)
const flags = new Set(rest.filter((a) => a.startsWith('--')))
const portArg = rest.find((a) => a.startsWith('--port='))
if (portArg && !(/^--port=\d+$/.test(portArg) && validPort(Number(portArg.slice('--port='.length))))) {
  console.error(`${portArg}: the port must be a whole number from 1 to 65535`)
  process.exit(2)
}

// Cleanup needs no configuration, so it works even when the config is gone or broken.
if (cmd === 'uninstall') {
  try {
    const r = uninstall()
    console.log(`Removed ${r.plist} and ${r.appDir}`)
    process.exit(0)
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}

let cfg
try {
  // As a login service it stays up instead of exiting when idle; it only refreshes while a page is open.
  cfg = loadConfig({
    ...(portArg ? { port: Number(portArg.split('=')[1]) } : {}),
    ...(flags.has('--service') ? { idleExitMinutes: 0 } : {}),
  })
} catch (e) {
  console.error(e.message)
  process.exit(2)
}

if (cmd === 'serve') serve(cfg)
else if (cmd === 'install') {
  let r
  try {
    r = install({ port: portArg ? cfg.port : null })
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
  console.log(
    `Installed ${r.appDir}\nLaunchAgent ${r.plist} (node ${r.node})\nLog ${r.log}\nOpen http://127.0.0.1:${cfg.port}/`,
  )
} else if (cmd === 'dump') {
  const snap = await makeRefresher(cfg).refresh()
  // A summary only: the running server keeps the full snapshot in ~/.local/state/pr-queue/queue.json.
  {
    for (const w of snap.warnings) console.log(`! ${w}`)
    const byKey = new Map(snap.prs.map((p) => [p.key, p]))
    for (const b of BUCKETS) {
      const keys = snap.buckets[b.id]
      console.log(`\n${b.title} (${keys.length})`)
      for (const k of keys) {
        const p = byKey.get(k)
        const days = Math.floor((Date.now() - Date.parse(p.createdAt)) / 86_400_000)
        console.log(
          `  ${p.priority.padEnd(6)} ${String(days).padStart(3)}d  ${p.repo}#${p.number}  ${p.title.slice(0, 60)}  [${[...p.reasons, ...p.badges].join('; ')}]`,
        )
      }
    }
    const kinds = {}
    for (const e of snap.graph.edges) kinds[e.kind] = (kinds[e.kind] || 0) + 1
    console.log(`\ngraph: ${snap.graph.nodes.length} nodes; edges ${JSON.stringify(kinds)}`)
  }
} else {
  console.error(`usage: pr-queue [serve|dump|install|uninstall] [--port=N]`)
  process.exit(2)
}
