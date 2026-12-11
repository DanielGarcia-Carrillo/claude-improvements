#!/bin/bash
# cloud-setup.sh: give a Claude Code cloud session the shared agent setup that
# a local machine gets from ~/.agents. A cloud environment's setup script runs
# it from the directory that holds the checkouts:
#   if [ -x claude-improvements/tools/cloud-setup.sh ]; then claude-improvements/tools/cloud-setup.sh; fi
# It installs the shared guides, links every mod's skills into ~/.agents/skills
# where the guides refer to them, and puts agent-github-relay on PATH. Project
# skills already load from each checkout's .claude/skills. It is idempotent
# and copies no secrets.
set -euo pipefail
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

mkdir -p "$HOME/.agents/guides" "$HOME/.agents/skills"
cp "$repo/baselines/pr-workflow.md" "$HOME/.agents/guides/pull-requests.md"
cp "$repo/baselines/issue-completion.md" "$HOME/.agents/guides/issue-completion.md"
cp "$repo/baselines/issue-triage.md" "$HOME/.agents/guides/issue-triage.md"

linked=0
for skill in "$repo"/mods/*/skills/*/; do
  target="$HOME/.agents/skills/$(basename "$skill")"
  if [[ -d $target && ! -L $target ]]; then
    echo "cloud-setup: $target is a directory, not a link; move it aside and run this again" >&2
    exit 1
  fi
  ln -sfn "${skill%/}" "$target"
  ((linked += 1))
done
# Cloud sessions can't hold the dgc-agent token; they act as the bot through relay.
mkdir -p "$HOME/.local/bin"
ln -sfn "$repo/tools/agent-github/relay" "$HOME/.local/bin/agent-github-relay"
echo "cloud-setup: installed 3 guides and $linked skill links in $HOME/.agents, and agent-github-relay in $HOME/.local/bin"
