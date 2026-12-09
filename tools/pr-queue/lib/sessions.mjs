// Agent sessions from local stores, for the graph. All reads are read-only and best-effort:
// these are other programs' internal files, so a missing or changed format yields no sessions
// rather than an error.
//
// - Claude desktop app: one JSON record per session (title, archived flag, the PRs it opened or
//   worked on, and the session it was spawned or forked from).
// - Codex: session_index.jsonl maps thread ids to names.
// - pr-watch: subs/<session id>/*.json lists the PRs each session watches.

import fs from "node:fs";
import path from "node:path";

function walk(dir, match, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, match, out);
    else if (match(e.name)) out.push(p);
  }
  return out;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function readDesktopSessions(dir) {
  const sessions = new Map();
  for (const file of walk(dir, (n) => /^local_[\w-]+\.json$/.test(n))) {
    const o = readJson(file);
    if (!o?.sessionId) continue;
    sessions.set(o.sessionId, {
      id: o.sessionId,
      source: "claude",
      title: typeof o.title === "string" ? o.title : null,
      archived: Boolean(o.isArchived),
      lastActivityAt: o.lastActivityAt || null,
      status: o.postTurnSummary?.status_category || null,
      needsAction: o.postTurnSummary?.needs_action || null,
      prUrls: (Array.isArray(o.prs) ? o.prs : []).map((p) => p?.url).filter((u) => typeof u === "string"),
      parent: o.spawnedFrom?.sessionId || null,
      forkedFrom: o.forkedFromSessionId || null,
    });
  }
  return sessions;
}

export function readCodexIndex(file) {
  const names = new Map();
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return names;
  }
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (o.id) names.set(o.id, { name: o.thread_name || null, updatedAt: o.updated_at || null });
    } catch {
      // skip a partly written line
    }
  }
  return names;
}

// Returns [{ session, owner, repo, number }] for pr-watch subscriptions to single PRs.
export function readPrWatchSubs(dir) {
  const out = [];
  let subs;
  try {
    subs = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
  } catch {
    return out;
  }
  for (const s of subs)
    for (const file of walk(path.join(dir, s.name), (n) => n.endsWith(".json"))) {
      const o = readJson(file);
      if (o?.kind === "pr" && o.owner && o.repo && o.number) out.push({ session: s.name, owner: o.owner, repo: o.repo, number: o.number });
    }
  return out;
}
