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

# The cloud rules go in first, so a later step that fails can't leave a session
# without them. The user CLAUDE.md applies to every session. Only the marked
# block is ours; anything else in the file stays as it is, and a file whose
# markers don't pair up is left alone rather than cut at the wrong place.
memory="$HOME/.claude/CLAUDE.md"
begin='<!-- cloud-setup: begin (managed by claude-improvements/tools/cloud-setup.sh) -->'
end='<!-- cloud-setup: end -->'
mkdir -p "$HOME/.claude"
touch "$memory"
kept=$(mktemp)
trap 'rm -f "$kept"' EXIT
if ! awk -v begin="$begin" -v end="$end" '
  $0 == begin { if (skip) exit 1; skip = 1; next }
  $0 == end { if (!skip) exit 1; skip = 0; next }
  index($0, "cloud-setup: begin") || index($0, "cloud-setup: end") { exit 1 }
  !skip { print }
  END { if (skip) exit 1 }
' "$memory" >"$kept"; then
  echo "cloud-setup: the cloud-setup markers in $memory don't pair up; fix or remove them and run this again" >&2
  exit 1
fi
{
  cat "$kept"
  printf '%s\n' "$begin"
  cat "$repo/tools/cloud-claude.md"
  printf '%s\n' "$end"
} >"$memory"

mkdir -p "$HOME/.agents/guides" "$HOME/.agents/skills"
cp "$repo/baselines/pr-workflow.md" "$HOME/.agents/guides/pull-requests.md"
cp "$repo/baselines/issue-completion.md" "$HOME/.agents/guides/issue-completion.md"
cp "$repo/baselines/issue-triage.md" "$HOME/.agents/guides/issue-triage.md"

# Cloud sessions can't hold the dgc-agent token; they act as the bot through relay.
mkdir -p "$HOME/.local/bin"
ln -sfn "$repo/tools/agent-github/relay" "$HOME/.local/bin/agent-github-relay"

linked=0
refused=0
for skill in "$repo"/mods/*/skills/*/; do
  target="$HOME/.agents/skills/$(basename "$skill")"
  if [[ -d $target && ! -L $target ]]; then
    echo "cloud-setup: $target is a directory, not a link; move it aside and run this again" >&2
    refused=1
    continue
  fi
  ln -sfn "${skill%/}" "$target"
  ((linked += 1))
done
echo "cloud-setup: installed the cloud rules in $memory, 3 guides and $linked skill links in $HOME/.agents and agent-github-relay in $HOME/.local/bin"
exit "$refused"
