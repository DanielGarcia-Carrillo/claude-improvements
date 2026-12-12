#!/bin/bash
# cloud-setup.sh: give a Claude Code cloud session the shared agent setup that
# a local machine gets from ~/.agents. Every cloud environment's setup script
# should be tools/cloud-environment-setup.sh, pasted whole: it runs this from the
# session's checkout, or clones claude-improvements first when there is none.
# It installs the shared guides, links every mod's skills into ~/.agents/skills
# where the guides refer to them, puts agent-github-relay on PATH and writes
# tools/cloud-claude.md into the user CLAUDE.md, which every session reads. Project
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

# Say so in every session: the user CLAUDE.md applies to all of them. Only the
# marked block is ours; anything else in the file stays as it is.
memory="$HOME/.claude/CLAUDE.md"
begin='<!-- cloud-setup: begin (managed by claude-improvements/tools/cloud-setup.sh) -->'
end='<!-- cloud-setup: end -->'
mkdir -p "$HOME/.claude"
touch "$memory"
kept=$(mktemp)
awk -v begin="$begin" -v end="$end" '
  $0 == begin { skip = 1; next }
  $0 == end { skip = 0; next }
  !skip { print }
' "$memory" >"$kept"
{
  cat "$kept"
  printf '%s\n' "$begin"
  cat "$repo/tools/cloud-claude.md"
  printf '%s\n' "$end"
} >"$memory"
rm -f "$kept"
echo "cloud-setup: installed 3 guides and $linked skill links in $HOME/.agents, agent-github-relay in $HOME/.local/bin and the cloud rules in $memory"
