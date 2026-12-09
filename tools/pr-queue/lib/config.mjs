// Configuration lives outside the repository, in ~/.config/pr-queue/config.json, because it
// names private repositories and accounts. Every field has a default except githubLogin.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = os.homedir();
// Overrides are made absolute here, so the server, its log and the LaunchAgent all agree.
export const CONFIG_FILE = path.resolve(process.env.PR_QUEUE_CONFIG || path.join(HOME, ".config/pr-queue/config.json"));
export const STATE_DIR = path.resolve(process.env.PR_QUEUE_STATE || path.join(HOME, ".local/state/pr-queue"));

export const DEFAULTS = {
  // GitHub login whose review queue this is. Required.
  githubLogin: null,
  // `gh` binary and environment used for every GitHub read. The default reads as a GitHub App
  // through a wrapper; leave ghEnv empty to read as whatever `gh` is signed in as.
  ghPath: path.join(HOME, ".local/bin/gh"),
  ghEnv: {},
  // Extra GitHub searches; the defaults cover PRs in the user's repositories and PRs they authored.
  extraSearches: [],
  ignoreAuthors: ["dependabot", "renovate"],
  ignoreRepos: [],
  // Failing checks that don't count: "check name", or "owner/repo:check name" for one repo.
  ignoreChecks: [],
  // Bare `#12` and `owner/repo#12` references are looked up only in repositories of these owners.
  refOwners: null, // null = [githubLogin]
  // Logins whose review at the head commit counts as an independent review.
  // Logins agents post as (besides a bot PR author), so a reply from them answers your comment.
  agentLogins: [],
  reviewBots: ["coderabbitai", "copilot-pull-request-reviewer"],
  // Extra label or project-field names mapped to priority 1 (urgent) – 4 (low).
  priorityLabels: {},
  // Linear team keys whose issue keys (KEY-123) link PRs to Linear issues.
  linearTeams: [],
  // macOS keychain service holding a read-only Linear personal API key.
  linearKeychainService: "LINEAR_API_KEY_READONLY",
  // Local session stores for the graph. Missing paths are skipped.
  desktopSessionsDir: path.join(HOME, "Library/Application Support/Claude/claude-code-sessions"),
  codexIndex: path.join(HOME, ".codex/session_index.jsonl"),
  prWatchSubsDir: path.join(HOME, ".local/state/pr-watch/subs"),
  port: 4747,
  refreshMinutes: 5,
  // Refresh in the background only while a page polled this recently.
  activeMinutes: 30,
  // Exit after this long with no page requests (0 = never).
  idleExitMinutes: 120,
};

export function loadConfig(overrides = {}) {
  let file = {};
  if (fs.existsSync(CONFIG_FILE)) file = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
  const cfg = { ...DEFAULTS, ...file, ...overrides };
  if (!cfg.githubLogin) throw new Error(`Set "githubLogin" in ${CONFIG_FILE} (see tools/pr-queue/README.md).`);
  cfg.refOwners ??= [cfg.githubLogin];
  cfg.priorityLabels = Object.fromEntries(Object.entries(cfg.priorityLabels).map(([k, v]) => [k.toLowerCase(), v]));
  return cfg;
}
