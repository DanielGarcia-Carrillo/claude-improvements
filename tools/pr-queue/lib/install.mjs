// Runs the dashboard as a macOS login service, so it doesn't depend on a checkout or a session.
// `install` copies the app to ~/.local/share/pr-queue/app and loads a LaunchAgent that starts it
// at login and restarts it if it stops; `uninstall` unloads it and removes the copy.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { CONFIG_FILE, STATE_DIR } from './config.mjs'

export const LABEL = 'local.pr-queue'
const LAUNCHCTL = '/bin/launchctl'
const HOME = os.homedir()
const APP_DIR = path.join(HOME, '.local/share/pr-queue/app')
const PLIST = path.join(HOME, 'Library/LaunchAgents', `${LABEL}.plist`)
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PARTS = ['pr-queue.mjs', 'server.mjs', 'lib', 'public', 'README.md']

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function plist({ node, script, log, port = null, env = {} }) {
  const args = [node, script, 'serve', '--service', ...(port != null ? [`--port=${port}`] : [])]
    .map((a) => `    <string>${xml(a)}</string>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin</string>
${Object.entries(env)
  .map(([k, v]) => `    <key>${xml(k)}</key>\n    <string>${xml(v)}</string>\n`)
  .join('')}  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>30</integer>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
</dict>
</plist>
`
}

const domain = () => `gui/${process.getuid()}`
const loaded = () => {
  try {
    execFileSync(LAUNCHCTL, ['print', `${domain()}/${LABEL}`], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
// bootout returns before the service is gone, and a bootstrap that races it fails with EIO,
// so wait (up to 10 seconds) until launchd no longer knows the label.
function unload() {
  try {
    execFileSync(LAUNCHCTL, ['bootout', `${domain()}/${LABEL}`], { stdio: 'ignore' })
  } catch {
    /* not loaded */
  }
  const pause = new Int32Array(new SharedArrayBuffer(4))
  for (let i = 0; i < 50 && loaded(); i++) Atomics.wait(pause, 0, 0, 200)
  if (loaded())
    throw new Error(
      `launchd still has ${LABEL} loaded after bootout, so nothing was removed. Run \`launchctl bootout ${domain()}/${LABEL}\`, then try again.`,
    )
}

export const validPort = (p) => Number.isInteger(p) && p > 0 && p < 65536

// launchd doesn't pass the shell's environment, so the config and state overrides that install
// validated go into the plist (as the absolute paths config.mjs resolved); otherwise the service
// would read the default files.

export function install({ port = null } = {}) {
  if (process.platform !== 'darwin') throw new Error('install sets up a macOS LaunchAgent; run `serve` elsewhere')
  if (port != null && !validPort(port)) throw new Error(`invalid port ${port}: use 1-65535`)
  // Copy into a fresh directory, then swap it in, so the running service never sees half a copy.
  const next = `${APP_DIR}.new`
  fs.rmSync(next, { recursive: true, force: true })
  fs.mkdirSync(next, { recursive: true })
  for (const part of PARTS) fs.cpSync(path.join(SRC, part), path.join(next, part), { recursive: true })
  unload()
  fs.rmSync(APP_DIR, { recursive: true, force: true })
  fs.renameSync(next, APP_DIR)

  fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })
  fs.mkdirSync(path.dirname(PLIST), { recursive: true })
  // The node binary that ran install: launchd has no shell PATH or version manager.
  const log = path.join(STATE_DIR, 'server.log')
  fs.writeFileSync(
    PLIST,
    plist({
      node: process.execPath,
      script: path.join(APP_DIR, 'pr-queue.mjs'),
      log,
      port,
      env: {
        ...(process.env.PR_QUEUE_CONFIG ? { PR_QUEUE_CONFIG: CONFIG_FILE } : {}),
        ...(process.env.PR_QUEUE_STATE ? { PR_QUEUE_STATE: STATE_DIR } : {}),
      },
    }),
  )
  execFileSync(LAUNCHCTL, ['bootstrap', domain(), PLIST])
  return { appDir: APP_DIR, plist: PLIST, log, node: process.execPath }
}

export function uninstall() {
  unload()
  fs.rmSync(PLIST, { force: true })
  fs.rmSync(APP_DIR, { recursive: true, force: true })
  return { plist: PLIST, appDir: APP_DIR }
}
