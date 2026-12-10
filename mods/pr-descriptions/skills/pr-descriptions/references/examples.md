# Example descriptions

Four descriptions written with this skill on 2026-12-10, before any was posted. Each starts with where the work came from and stays short. CodeRabbit's summary block, which follows the attribution line on the live PRs, is left out.

## New tool from Daniel's suggestion (claude-improvements #72, public, draft)

What it shows: Origin from a review conversation, described without naming the private project; a placement decision explained in one paragraph; checks from CI at the head; an honest draft note.

~~~~markdown
While reviewing an in-house project's PR that added this collector, Daniel asked whether a tool this generic belonged in the shared baselines. It does: projects whose Python is a folder of scripts, tested by running `test-*.py` files rather than pytest, have no shared way to measure line coverage. A plain `coverage run` misses scripts the tests start as child processes and reports only files that ran. This PR adds the collector to `baselines/general/optional/coverage-python/` so projects can vendor one reviewed copy.

## Changes

- `measure-python.py`, a uv script pinning `coverage` 7.14.3, with its lock. It follows child processes, reports every selected source (even ones no test runs), and fails on a failing test, a path mismatch, an empty selection or zero statements run.
- Attribution is exact: a test that runs a fixture copy credits the copy, and report keys match across POSIX and Windows paths.
- A README on vendoring it (copy, never fetch at CI time) and its options. Requires uv and Python 3.12+.
- `mise run verify` runs its 15 tests through a new `coverage-python:test` task.

It lives in `general/optional/`, not `general/files/`, because the scaffolder copies `general/files/` into every project, where the Python template's ruff `ALL` would lint it.

Start with `select`, `measure` and `read_report` in `measure-python.py`. The lock is generated (`uv lock --script measure-python.py`).

## Checks

CI ran `mise run verify` at `5613882` and passed. CI runs only on Linux; the Windows path handling is unit-tested.

Draft. CodeRabbit reviewed `86ecf07`; the head adds only the Node pin a rebase dropped.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
~~~~

## Documentation from Daniel's request (claude-improvements #76, public, draft)

What it shows: A why the diff can't show; changes summarized as outcomes rather than repeating the exploration; a "Not run" line for untested recipes; review evidence by link.

~~~~markdown
Daniel asked for an evaluation of Miri, loom and Kani for one of our Rust repos, and then for the Rust baseline. The baseline's "Add when needed" table offered "Miri in CI" for FFI-only `unsafe`, which can't work: Miri doesn't run FFI tests. This PR replaces that row with one row per trigger and adds an exploration with a recipe for each tool. The evaluated repo forbids `unsafe`; it had one loom target and nothing that justified Kani or Miri.

## Changes

- **`baselines/rust/README.md`:** six rows (own `unsafe`, FFI, concurrent protocol, hand-written sync, bounded inputs, untrusted parsers), each linking to its recipe. FFI moves from Miri to cargo-careful with AddressSanitizer. The `unsafe` row adds `multiple_unsafe_ops_per_block` and fixes an `#[expect]` example that wasn't valid Rust.
- **`baselines/explorations/rust-verification.md`** (new): pinned-nightly recipes and SHA-pinned job sketches for Miri and Kani, loom set-ups with and without a cfg, and install notes for cargo-careful, cargo-fuzz, bolero and shuttle.

No template changes, and no tool becomes a default.

## Checks

- Versions, pins and tool behavior checked against primary sources on 2026-12-09; action SHAs match the Rust template's CI.
- CI ran `mise run verify` at `539f2cb` and passed.
- Not run: no tool was installed, so the recipes and job sketches are untested and run times are estimates.

CodeRabbit's [three findings at `b400b32`](https://github.com/DanielGarcia-Carrillo/claude-improvements/pull/76#pullrequestreview-6274347809) are fixed in `539f2cb`, and its [review there](https://github.com/DanielGarcia-Carrillo/claude-improvements/pull/76#issuecomment-7576085484) found nothing new.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
~~~~

## Follow-up to agent review feedback (claude-improvements #75, public, merged)

What it shows: Origin in CodeRabbit's deferred findings; user-visible effects first; changes grouped by commit; where to start in a diff that is mostly re-indentation; a risk note and the untested browser code.

~~~~markdown
CodeRabbit's reviews of #73 ([1](https://github.com/DanielGarcia-Carrillo/claude-improvements/pull/73#pullrequestreview-6270227980), [2](https://github.com/DanielGarcia-Carrillo/claude-improvements/pull/73#pullrequestreview-6270576465), [3](https://github.com/DanielGarcia-Carrillo/claude-improvements/pull/73#pullrequestreview-6272782796)) raised 14 Minor pr-queue findings, each marked as deferred in a reply on its thread. This PR fixes them in three commits. Before it, a `gh` that exited early crashed the server, one unresolvable Linear key lost all Linear data for a refresh, failed requests didn't show on the page, a corrupt `snoozed.json` was overwritten, and the headers didn't work from the keyboard.

## Changes

- `83b7b0e`: Verify verdicts count on issues linked only by a Linear attachment. Headers are keyboard-accessible buttons. In the Milestones tab, the repo, author and drafts filters now apply through each task's PRs, so tasks with no matching PR are hidden and the "PRs need you" count follows the filter.
- `c96e743`: a bad `--port` stops every command with exit code 2. `install` and `uninstall` stop if launchd keeps the agent. Escaped brackets in link text are literal.
- `5ec8065`: an early `gh` exit is reported, not a crash. A failed Linear batch is retried key by key. Failed requests show as notices, and the last good data stays on screen. A corrupt snooze file is set aside. Oversized requests get a 413.

Most of the `public/app.js` diff is re-indentation. The logic is in `fetchLinear`, the top of `renderMilestones`, `act`, `renderNotices`, `loadSnoozes` and `readBody`.

## Risk

Any failed Linear detail batch, including a rate limit or an auth error, now costs up to 10 more requests, and keys that still fail are dropped silently. Attachment-only links add one round of requests per refresh. Nothing is migrated, so a revert restores the old behavior.

## Checks

`mise run verify` passes at `5ec8065`: oxlint, `oxfmt --check` and 70 tests, with 94% line coverage of `lib/` and the top-level modules. The browser code in `public/` has no tests and no recorded manual check, and the path where launchd keeps the agent wasn't exercised.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
~~~~

## Bug fixes inside an upstream template (anytype-heart #7, public fork)

What it shows: The upstream's template filled in with nothing deleted; part of a workstream; one numbered line per commit; risk on a data migration; checks from a patch-identical run on another PR.

~~~~markdown
---

- [ ] I understand that contributing to this repository will require me to agree with the [CLA](https://github.com/anyproto/.github/blob/main/docs/CLA.md)

N/A: this PR targets the fork's `main`. Commits that go upstream will get their own PRs there.

---

### Description

Part of getting the fork's CI green: when #5 restored "Unit test" on fork PRs, unit tests failed on upstream develop at c489445, this branch's merge base. Most failures come from the any-store v2 switch, and four are real bugs, not stale tests. One commit per cause, so most can go upstream on their own; commits 4 and 7 build on commit 2.

1. **runstore** (2ce55aa): a damaged v2 run db now counts as corrupted, so the startup sweep deletes it instead of failing on every start. `TestCreateOpen`, `TestSweepRuns`.
2. **runstore** (3bedab1): run dbs share one refcounted handle per process, because v2 can't open a file twice. A status poll no longer fails beside the sweep or a live run. `TestOpenStatusReader`, `TestActiveRegistry`, new `TestSharedDbHandle`.
3. **resume, test-only** (7acb978): the cross-version test closes the store before editing the db. `TestLoad`.
4. **runstore** (57f4701): a v1 run db left by an older version is migrated at its first writable open, so its run can resume or compensate. `run.db.v1` is kept until the dir is disposed. `TestFrozenCoreFixture`, `TestFrozenCoreRawFields`.
5. **database** (396f36b): Less and LessOrEqual filters match a missing or null value again, as live subscriptions do. Before, an object with no due date dropped out of "due on or before today". `TestFilterDate`.
6. **enginetest, test-only, Linux** (4ac86a3): crash tests read expected creation times back from the files, since Linux reports ctime.
7. **runstore** (02cc95c): a failed open reports the handle release's error instead of dropping it.

Not covered: Linux import uses ctime as the creation date, which chmod or rename changes. That needs statx and a separate PR.

Look hardest at `runstore/dbhandle.go` (the shared registry, writers waiting for readers, the migration hook) and `matchesMissing` in `database/filter.go`, which changes every Less query.

**Risk:** the migration swaps in a v2 file and keeps the v1 file on failure. The sweep now deletes damaged v2 run dirs it used to skip. Less queries return more objects. A writable open waits, bounded by its context, while status readers hold the db. Each commit reverts on its own, except commits 4 and 7 need commit 2.

**Checks:** CI at 02cc95c never reached the tests; `unit-test` and smoke stopped on a Go/tantivy build error that `main` now pins around. #8 ran the same seven commits (patch-identical, checked with `git patch-id`) on top of #5, and `unit-test` passed at 9cd5c5b on macOS. Commit 6 hasn't run on Linux.

### What type of PR is this? (check all applicable)

- [ ] 🍕 Feature
- [x] 🐛 Bug Fix
- [ ] 📝 Documentation Update
- [ ] 🎨 Style
- [ ] 🧑‍💻 Code Refactor
- [ ] 🔥 Performance Improvements
- [x] ✅ Test
- [ ] 🤖 Build
- [ ] 🔁 CI

### Related Tickets & Documents

Follow-up to #5. #8 is the CI-only run of these commits.

### Mobile & Desktop Screenshots/Recordings

None. No UI changes.

### Added tests?

- [x] 👍 yes
- [ ] 🙅 no, because they aren't needed
- [ ] 🙋 no, because I need help

### Added to documentation?

- [ ] 📜 README.md
- [ ] 📓 [tech-docs](https://github.com/anyproto/tech-docs)
- [x] 🙅 no documentation needed

### [optional] Are there any post-deployment tasks we need to perform?

None. The migration runs on its own.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
~~~~
