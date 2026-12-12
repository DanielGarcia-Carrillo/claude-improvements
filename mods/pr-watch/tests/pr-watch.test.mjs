// Unit tests for pr-watch's delivery logic: run with `node --test mods/pr-watch/tests/`.
//
// The script is imported, not run. Everything it would touch is replaced:
// - GitHub: `io.gh` answers GraphQL from an in-memory world (fakeGitHub below).
// - The clock: Node's mock timers set Date where a test depends on time.
// - The filesystem: PR_WATCH_HOME points every path at a temporary directory, and
//   `fs` methods are mocked where a test forces a race between two processes.
// - The daemon: `io.ensureDaemon` is a stub, so no daemon starts.
// Nothing reaches the network, `~/.local/state/pr-watch` or a running daemon.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, mock, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT = fileURLToPath(new URL("../skills/pr-watch/pr-watch.mjs", import.meta.url));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "pr-watch-unit-"));
const HOME = path.join(ROOT, "state");
process.env.PR_WATCH_HOME = HOME; // read once, when the script is imported
delete process.env.CLAUDE_PID; // a wait stops when this process is gone
delete process.env.PR_WATCH_AS;
const pw = await import(SCRIPT);
const { io } = pw;
const realIo = { ...io };

const OLD = "2020-01-01T00:00:00Z";
const HEAD = "a".repeat(40);
const KEY = "pr~owner~repo~5";
const REF = "owner/repo#5";

// ---------- fixtures ----------
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const comment = (id, login, body, at = iso()) => ({
  id,
  body,
  createdAt: at,
  publishedAt: at,
  url: `https://github.com/c/${id}`,
  authorAssociation: "COLLABORATOR",
  author: { __typename: "User", login },
});
const check = (name, conclusion = "SUCCESS", { status = "COMPLETED", workflow = 1, run = workflow, created = OLD } = {}) => ({
  __typename: "CheckRun",
  name,
  status,
  conclusion: status === "COMPLETED" ? conclusion : null,
  startedAt: OLD,
  completedAt: OLD,
  checkSuite: { workflowRun: { databaseId: run, createdAt: created, workflow: { databaseId: workflow, name: `wf${workflow}` } } },
});
function pull(number, { state = "OPEN", checks = [check("build")], more = false, comments = [], author = "dgc-agent" } = {}) {
  return {
    number,
    url: `https://github.com/owner/repo/pull/${number}`,
    title: `PR ${number}`,
    state,
    isDraft: false,
    mergeable: "MERGEABLE",
    headRefOid: HEAD,
    author: { login: author },
    timelineItems: { nodes: [] },
    reviews: { nodes: [] },
    comments: { nodes: comments },
    reviewThreads: { totalCount: 0, nodes: [] },
    commits: { nodes: [{ commit: { oid: HEAD, statusCheckRollup: { contexts: { pageInfo: { hasNextPage: more }, nodes: checks } } } }] },
  };
}

// GitHub as pr-watch sees it. `world.prs` maps "owner/repo#N" to a PR; the sets mark PRs
// that read partially (no commits) or fail, and `down` makes every call fail. Hooks run
// inside a call, before the world is read (`onQuery`) or after (`afterRead`), which is how
// a test puts another process's action in the middle of the daemon's read.
function fakeGitHub(world, hooks = {}) {
  return (args, input) => {
    if (world.down) throw new Error("gh api failed: connect: connection refused");
    const { query } = JSON.parse(input);
    hooks.onQuery?.(query);
    if (query.includes("pullRequests(")) {
      const [, owner, name] = query.match(/repository\(owner: "([^"]+)", name: "([^"]+)"\)/);
      const repo = `${owner}/${name}`.toLowerCase();
      const nodes = Object.entries(world.prs)
        .filter(([k, p]) => k.startsWith(`${repo}#`) && p.state === "OPEN")
        .map(([, p]) => ({ number: p.number, author: p.author }));
      const size = world.pageSize ?? 100;
      const start = Number(query.match(/after: "(\d+)"/)?.[1] ?? 0);
      const more = start + size < nodes.length;
      const page = { pageInfo: { hasNextPage: more, endCursor: more ? String(start + size) : null }, nodes: nodes.slice(start, start + size) };
      return JSON.stringify({ data: { repository: { pullRequests: page } } });
    }
    const data = {};
    const errors = [];
    for (const [, alias, owner, name, number] of query.matchAll(/(p\d+): repository\(owner: "([^"]+)", name: "([^"]+)"\) \{ pullRequest\(number: (\d+)\)/g)) {
      const key = `${owner}/${name}#${number}`.toLowerCase();
      const pr = world.prs[key];
      if (!pr || world.broken?.has(key)) {
        data[alias] = { pullRequest: null };
        errors.push({ type: pr ? "INTERNAL" : "NOT_FOUND", path: [alias, "pullRequest"], message: pr ? "Something went wrong" : "Could not resolve" });
      } else if (world.partial?.has(key)) {
        data[alias] = { pullRequest: { ...structuredClone(pr), commits: null } };
        errors.push({ type: "INTERNAL", path: [alias, "pullRequest", "commits"], message: "Something went wrong" });
      } else data[alias] = { pullRequest: structuredClone(pr) };
    }
    hooks.afterRead?.();
    return JSON.stringify(errors.length ? { data, errors } : { data });
  };
}

// ---------- helpers ----------
class Exit extends Error {
  constructor(code) {
    super(`exit ${code}`);
    this.code = code;
  }
}
let output;
const live = [];
function fakeProcess(sub) {
  // A live process that pr-watch takes for one of its own (`pr-watch <sub>` in its command).
  const p = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "pr-watch", sub], { stdio: "ignore" });
  live.push(p);
  return p.pid;
}
function deadPid() {
  const p = spawn("/usr/bin/true", { stdio: "ignore" });
  return new Promise((resolve) => p.on("exit", () => resolve(p.pid)));
}
const subFile = (who, key = KEY) => path.join(HOME, "subs", who, `${key}.json`);
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const write = (f, value) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof value === "string" ? value : JSON.stringify(value));
};
const add = (who, ref = REF) => pw.cmdAdd({ _: [ref], author: [], as: who });
const addRepo = (who, authors = []) => pw.cmdAdd({ _: [], author: authors, as: who, repo: "owner/repo" });
// Every event delivered to `who` so far; taking them empties the inbox.
function events(who) {
  const dir = path.join(HOME, "inbox", who);
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  const out = files.flatMap((f) => readJson(path.join(dir, f)));
  for (const f of files) fs.rmSync(path.join(dir, f));
  return out;
}
const types = (list) => list.map((e) => e.type);
const flags = (who, extra = {}) => ({ _: [], author: [], as: who, ...extra });

beforeEach(() => {
  fs.rmSync(HOME, { recursive: true, force: true });
  fs.mkdirSync(HOME, { recursive: true });
  write(path.join(HOME, "daemon.pid"), { pid: process.pid }); // pollOnce runs as the daemon
  output = [];
  Object.assign(io, realIo, {
    gh: () => {
      throw new Error("no GitHub in unit tests");
    },
    write: (text) => output.push(text),
    exit: (code) => {
      throw new Exit(code);
    },
    ensureDaemon: () => false,
    sleep: async () => {
      throw new Error("this test doesn't expect a wait to sleep");
    },
  });
  mock.method(console, "log", () => {});
  mock.method(console, "error", () => {});
});
afterEach(() => {
  mock.restoreAll();
  mock.timers.reset();
});
after(() => {
  for (const p of live) p.kill();
  fs.rmSync(ROOT, { recursive: true, force: true });
});

// ---------- locks ----------
test("reclaiming never moves aside a lock a live process holds", () => {
  // A third process creating the lock while a reclaimer has it moved aside used to leave
  // the live holder without its lock (the old rename-check-restore reclaim).
  const lock = path.join(HOME, "subs/t1/waiter.lock");
  const holder = fakeProcess("wait");
  write(lock, { pid: holder });
  const realRename = fs.renameSync.bind(fs);
  const realWrite = fs.writeFileSync.bind(fs);
  mock.method(fs, "renameSync", (from, to) => {
    realRename(from, to);
    if (from === lock) realWrite(lock, JSON.stringify({ pid: 999999 }));
  });
  pw.removeStale(lock, "wait");
  assert.equal(readJson(lock).pid, holder);
});

test("a stale lock is reclaimed only through the reclaim lock, and an old reclaim lock is cleared", async () => {
  const lock = path.join(HOME, "subs/t1/waiter.lock");
  const dead = await deadPid();
  write(lock, { pid: dead });
  write(`${lock}.reclaim`, { pid: 424242 }); // another process is reclaiming right now
  pw.removeStale(lock, "wait");
  assert.equal(readJson(lock).pid, dead, "reclaimed while another process held the reclaim lock");
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 60_000 }); // that process was killed
  pw.removeStale(lock, "wait");
  assert.equal(fs.existsSync(lock), false);
  assert.equal(fs.existsSync(`${lock}.reclaim`), false);
});

test("a reclaim lock released during the age check is taken, not cleared as abandoned", async () => {
  const lock = path.join(HOME, "subs/t1/waiter.lock");
  const mutex = `${lock}.reclaim`;
  write(lock, { pid: await deadPid() });
  write(mutex, { pid: 1 });
  const third = JSON.stringify({ pid: 333333 });
  const realStat = fs.statSync.bind(fs);
  const realWrite = fs.writeFileSync.bind(fs);
  let fired = false;
  mock.method(fs, "statSync", (p, ...rest) => {
    if (p === mutex && !fired) {
      // The holder releases it, and a third process takes it, around the age check.
      fired = true;
      fs.rmSync(mutex);
      realWrite(mutex, third);
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    }
    return realStat(p, ...rest);
  });
  pw.removeStale(lock, "wait");
  assert.equal(fs.readFileSync(mutex, "utf8"), third);
});

test("a wait whose lock another wait took leaves the events to it", async () => {
  write(subFile("t1"), { kind: "pr", owner: "owner", repo: "repo", number: 5, since: iso() });
  const lock = path.join(HOME, "subs/t1/waiter.lock");
  const other = fakeProcess("wait");
  let sleeps = 0;
  io.sleep = async () => {
    if (++sleeps > 2) throw new Error("the wait kept going without its lock");
    write(lock, { pid: other });
    write(path.join(HOME, "inbox/t1", `${Date.now()}-1-0.json`), [{ pr: REF, type: "comment", text: "for the holder" }]);
  };
  await pw.cmdWait(flags("t1", { json: true }));
  assert.equal(JSON.parse(output.join("")).alreadyRunning, other);
  assert.deepEqual(types(events("t1")), ["comment"]);
});

// ---------- inbox ----------
test("events a dead reader claimed come back before 'no subscriptions'", async () => {
  for (const command of ["wait", "inbox"]) {
    output = [];
    write(path.join(HOME, "inbox/t1", `${Date.now()}-1-0.json.claimed-${await deadPid()}`), [{ pr: REF, type: "merged" }]);
    if (command === "wait") await pw.cmdWait(flags("t1", { json: true }));
    else pw.cmdInbox(flags("t1", { json: true }));
    assert.deepEqual(types(JSON.parse(output.join("")).events), ["merged"], command);
  }
});

test("a wait that resumes after its deadline takes only what came before it", async () => {
  const t0 = Date.parse("2026-12-10T00:00:00Z");
  mock.timers.enable({ apis: ["Date"], now: t0 });
  write(subFile("t1"), { kind: "pr", owner: "owner", repo: "repo", number: 5, since: iso() });
  const inbox = path.join(HOME, "inbox/t1");
  io.sleep = async () => {
    // Suspended (the machine slept) past the 2-second deadline.
    write(path.join(inbox, `${t0 + 1000}-1-0.json`), [{ pr: REF, type: "comment", text: "in time" }]);
    write(path.join(inbox, `${t0 + 4000}-1-1.json`), [{ pr: REF, type: "comment", text: "too late" }]);
    mock.timers.tick(5000);
  };
  await pw.cmdWait(flags("t1", { json: true, timeout: "2s" }));
  assert.deepEqual(JSON.parse(output.join("")).events.map((e) => e.text), ["in time"]);
  assert.deepEqual(fs.readdirSync(inbox), [`${t0 + 4000}-1-1.json`]);
});

// ---------- the daemon's polls ----------
function daemonWith(world, hooks) {
  io.gh = fakeGitHub(world, hooks);
  const state = { prs: {} };
  return { state, poll: () => pw.pollOnce(state) };
}

test("repository subscriptions read every page of open PRs", () => {
  const world = { pageSize: 2, prs: {} };
  for (const n of [1, 2, 3, 4]) world.prs[`owner/repo#${n}`] = pull(n, { author: "bob" });
  world.prs[REF] = pull(5, { author: "alice" });
  const { state, poll } = daemonWith(world);
  addRepo("t1", ["alice"]);
  poll();
  assert.ok(state.prs[KEY]?.state, "alice's PR on the third page wasn't found");
  assert.equal(state.prs["pr~owner~repo~1"], undefined);
});

test("read errors reach author-filtered subscribers before any read succeeds", () => {
  const world = { prs: { [REF]: pull(5, { author: "alice" }) }, broken: new Set([REF]) };
  const { poll } = daemonWith(world);
  addRepo("t1", ["alice"]);
  for (let i = 0; i < 3; i++) poll();
  assert.match(events("t1").find((e) => e.type === "watcher_error")?.text ?? "", /reading this PR failed 3 times/);
});

test("a session that subscribes during a read gets the comments it found", () => {
  const world = { prs: { [REF]: pull(5) } };
  let during = null;
  const { poll } = daemonWith(world, {
    onQuery: (q) => {
      if (!during || !q.includes("pullRequest(number")) return;
      const act = during;
      during = null;
      act();
    },
  });
  add("t0");
  poll();
  during = () => {
    add("t1"); // another session subscribes while the daemon reads; then a comment comes
    world.prs[REF] = pull(5, { comments: [comment("c1", "alice", "posted during the read")] });
  };
  poll();
  assert.deepEqual(types(events("t1")), ["comment"]);
  assert.deepEqual(types(events("t0")), ["comment"]);
});

test("CI that finishes between add and the first poll still wakes the session", () => {
  const world = { prs: { [REF]: pull(5, { checks: [check("build", null, { status: "IN_PROGRESS" })] }) } };
  const { poll } = daemonWith(world);
  add("t1");
  world.prs[REF] = pull(5);
  poll();
  assert.deepEqual(types(events("t1")), ["ci_passed"]);
});

test("a subscription re-added during a read isn't ended or told 'closed' by that read", () => {
  // Both adds in the same millisecond, as on a fast machine: the re-add must still differ.
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const world = { prs: { [REF]: pull(5) } };
  let during = null;
  const { poll } = daemonWith(world, {
    afterRead: () => {
      if (!during) return;
      const act = during;
      during = null;
      act();
    },
  });
  add("t1");
  poll();
  world.prs[REF] = pull(5, { state: "CLOSED" });
  during = () => {
    // The daemon has read it closed; it reopens and the session subscribes again.
    world.prs[REF] = pull(5);
    add("t1");
  };
  poll();
  assert.ok(fs.existsSync(subFile("t1")), "the poll ended the new subscription");
  poll();
  assert.deepEqual(types(events("t1")), []);
  assert.ok(fs.existsSync(subFile("t1")));
});

test("a CI baseline waits for a complete check rollup", () => {
  const world = { prs: { [REF]: pull(5) } };
  const { state, poll } = daemonWith(world);
  add("t0");
  poll(); // the daemon sees success
  world.prs[REF] = pull(5, { checks: [check("build", "FAILURE")] });
  add("t1"); // told it failed
  world.prs[REF] = pull(5, { more: true, checks: [check("build", "FAILURE")] });
  poll(); // more than 100 checks: no CI result
  assert.equal(state.prs[KEY].ciLast, "success");
  world.prs[REF] = pull(5);
  poll();
  assert.deepEqual(types(events("t1")), ["ci_passed"]);
  assert.deepEqual(types(events("t0")), []);
});

test("an incomplete rollup reads as pending and keeps the last complete result", () => {
  assert.equal(pw.ciStatus(pull(5, { more: true, checks: [check("build", "FAILURE")] })).status, "pending");
  const world = { prs: { [REF]: pull(5, { checks: [check("build", null, { status: "IN_PROGRESS" })] }) } };
  const { state, poll } = daemonWith(world);
  add("t1");
  poll();
  world.prs[REF] = pull(5);
  poll();
  assert.deepEqual(types(events("t1")), ["ci_passed"]);
  // The first page shows an older failed run; a newer pass may be on the next.
  world.prs[REF] = pull(5, { more: true, checks: [check("build", "FAILURE")] });
  poll();
  assert.equal(state.prs[KEY].ciLast, "success");
  world.prs[REF] = pull(5);
  poll();
  assert.deepEqual(types(events("t1")), []);
});

test("an incomplete first read doesn't revive the CI result from before", () => {
  const world = { prs: { [REF]: pull(5, { more: true, checks: [check("build", "FAILURE")] }) } };
  const { state, poll } = daemonWith(world);
  // Before nobody followed it, the daemon saw this head fail.
  state.prs[KEY] = { owner: "owner", repo: "repo", number: 5, seen: [], state: "OPEN", head: HEAD, ciLast: "failure", mergeable: "MERGEABLE", untracked: true, lastSeenAt: Date.now() };
  add("t1");
  poll();
  assert.equal(state.prs[KEY].ciLast, "pending");
  world.prs[REF] = pull(5, { checks: [check("build", "FAILURE")] });
  poll();
  assert.deepEqual(types(events("t1")), ["ci_failed"]);
});

test("a partial first read keeps the PR at its first observation and records no CI", () => {
  const world = { prs: { [REF]: pull(5) }, partial: new Set([REF]) };
  const { state, poll } = daemonWith(world);
  state.prs[KEY] = { owner: "owner", repo: "repo", number: 5, seen: [], state: "CLOSED", head: HEAD, ciLast: "success", mergeable: "MERGEABLE", untracked: true, lastSeenAt: Date.now() };
  // Subscribed while GitHub couldn't be checked: no baseline.
  write(subFile("t1"), { kind: "pr", owner: "owner", repo: "repo", number: 5, since: iso() });
  poll();
  assert.equal(state.prs[KEY].state, undefined);
  assert.equal(state.prs[KEY].ciLast, undefined);
  world.partial.clear();
  world.prs[REF] = pull(5, { state: "CLOSED" });
  poll();
  assert.deepEqual(types(events("t1")), ["closed"]);
  assert.equal(fs.existsSync(subFile("t1")), false);
});

test("add records no baseline from a partial read", () => {
  io.gh = fakeGitHub({ prs: { [REF]: pull(5) }, partial: new Set([REF]) });
  add("t1");
  assert.equal(readJson(subFile("t1")).baseline, undefined);
  io.gh = fakeGitHub({ prs: { [REF]: pull(5) } });
  add("t2");
  assert.equal(readJson(subFile("t2")).baseline.ciLast, "success");
});

test("an outage seen only through repository listings fails the poll", () => {
  const { poll } = daemonWith({ prs: {}, down: true });
  addRepo("t1");
  assert.throws(poll, /listing open PRs failed for every repository/);
  assert.deepEqual(types(events("t1")), []);
});

test("listing error counts go with their repository subscription", () => {
  const { state, poll } = daemonWith({ prs: { [REF]: pull(5) } });
  state.repoErrors = { "repo~owner~gone": 7 };
  add("t1");
  poll();
  assert.deepEqual(state.repoErrors, {});
});

// ---------- upgrades ----------
test("a process started before an upgrade judges the daemon by the script on disk", async () => {
  // A copy of the script, imported before it is "upgraded", stands in for an old wait.
  const copy = path.join(ROOT, "copy", "pr-watch.mjs");
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.copyFileSync(SCRIPT, copy);
  const old = await import(`${pathToFileURL(copy).href}?t=${Date.now()}`);
  const later = Date.now() / 1000 + 5;
  fs.utimesSync(copy, later, later);
  const daemon = fakeProcess("daemon");
  write(path.join(HOME, "daemon.pid"), { pid: daemon });
  write(path.join(HOME, "daemon.json"), { pid: daemon, version: String(fs.statSync(copy).mtimeMs), at: Date.now() });
  assert.equal(old.daemonHealthy(), true);
});
