# PR watch

The Claude desktop app's PR monitor only watches pull requests that `gh`'s
signed-in user authored, so it can't watch PRs a GitHub App bot opens. This
skill replaces it for every agent session on one Mac, Claude Code and Codex
alike: each session subscribes to its PRs, one shared daemon polls GitHub for
all of them, and `pr-watch wait`, run as a background task, exits when
something changes, which wakes the session.

[`pr-watch.mjs`](skills/pr-watch/pr-watch.mjs) is the command and the daemon,
with no dependencies beyond Node. [SKILL.md](skills/pr-watch/SKILL.md) covers
usage, the events and what wakes a session. State lives in
`~/.local/state/pr-watch/`, outside the skill directory.

In this checkout, invoke `$pr-watch` in Codex or `/pr-watch` in Claude Code.
The repository's two discovery links point to this same source.

## Install

Link the skill directory from the main checkout, never from a worktree:
removing the worktree would break the skill for every agent. Then link the
command onto `PATH` through that skill link.

```bash
ln -s ~/src/claude-improvements/mods/pr-watch/skills/pr-watch ~/.agents/skills/pr-watch
ln -s ../../.agents/skills/pr-watch ~/.claude/skills/pr-watch
ln -s ~/.agents/skills/pr-watch/pr-watch.mjs ~/.local/bin/pr-watch
```

The script reads GitHub only through `~/.local/bin/gh` with
`AGENT_GITHUB_APP=dgc-agent`, so it needs that wrapper and the App's
credentials.

## Upgrades

The daemon records the modification time of the script it runs and exits
when it changes; the next `wait`, `inbox` or `add` starts the new version.
Pulling a change to `pr-watch.mjs` into the main checkout is the whole
upgrade. Waits that were already running keep the old version's time, so
until each one wakes and is re-armed, they treat the new daemon as stale and
restart it about every 20 seconds. Events aren't lost, since the daemon's
state is on disk, but GitHub gets polled more often for a while.

## Checks

[`tests/test_pr_watch.py`](../../tests/test_pr_watch.py) runs the script
against a fake `gh`, in a temporary state directory and home, with the
script's test overrides (`PR_WATCH_HOME`, `PR_WATCH_GH`,
`PR_WATCH_INTERVAL`, `PR_WATCH_IDLE_MINUTES`). It covers each subcommand's
arguments, how subscriptions are stored, event lines, the daemon's polling,
and how `ps` is found. It never reaches GitHub or the daemon sessions use.
`mise run verify` runs it with the repository's other Python tests:

```bash
mise exec -- uv run --no-project --python 3.15 python -m unittest tests.test_pr_watch
```

The script doesn't follow tools/pr-queue's oxlint and oxfmt rules, so those
aren't run on it.
