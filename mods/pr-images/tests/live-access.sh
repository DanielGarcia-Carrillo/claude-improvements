#!/bin/bash
# Live checks of what pr-images claims about access, cloning and CI.
#
# Usage: AGENT_GITHUB_APP=dgc-agent mods/pr-images/tests/live-access.sh \
#          --repo OWNER/PRIVATE_REPO --other-repo NAME [--ci]
#
# Needs the dgc-agent App's key (~/.config/agent-github/dgc-agent.pem) and
# network access, so `mise run verify` doesn't run it. It uploads one small
# PNG with pr-images to the private repo, then checks that:
#   1. the bot, with read access, gets the file (control);
#   2. anonymous requests get 404 on every URL form;
#   3. a valid GitHub token without access to the repo gets 404: an App
#      token scoped to --other-repo only, which can itself read that repo;
#   4. GitHub's Markdown renderer leaves the image URL on github.com rather
#      than proxying it through Camo, so no anonymous copy exists;
#   5. the ref is not a branch, and a default clone does not fetch it.
# With --ci it also pushes a commit whose tree has a workflow triggered by
# every push, to a branch (control: a run starts) and to a ref under
# refs/agent-assets/ (no run starts), then deletes both refs. That spends a
# few seconds of the repository's Actions minutes.
set -euo pipefail

repo='' other='' ci=0
while (($#)); do
  case "$1" in
    --repo) repo=$2 && shift 2 ;;
    --other-repo) other=$2 && shift 2 ;;
    --ci) ci=1 && shift ;;
    *) echo "unknown argument $1" >&2 && exit 2 ;;
  esac
done
[[ -n $repo && -n $other ]] || {
  echo "usage: $0 --repo OWNER/PRIVATE_REPO --other-repo NAME [--ci]" >&2
  exit 2
}
[[ -n ${AGENT_GITHUB_APP:-} ]] || {
  echo "AGENT_GITHUB_APP is not set" >&2
  exit 2
}

here=$(cd "$(dirname "$0")" && pwd)
pr_images="$here/../skills/pr-images/pr-images"
owner=${repo%%/*}
work=$(mktemp -d)
scoped='' probe_refs=()
cleanup() {
  # Best effort: one failed step must not skip the others.
  local ref
  for ref in ${probe_refs[@]+"${probe_refs[@]}"}; do
    gh api -X DELETE "repos/$repo/git/$ref" >/dev/null 2>&1 || :
  done
  if [[ -n $scoped ]]; then
    curl -fsS -o /dev/null -X DELETE -H "Authorization: Bearer $scoped" https://api.github.com/installation/token || :
  fi
  rm -rf "$work"
}
trap cleanup EXIT

failures=0
check() { # check NAME EXPECTED ACTUAL
  if [[ $2 == "$3" ]]; then
    printf 'ok    %s\n' "$1"
  else
    printf 'FAIL  %s: expected %s, got %s\n' "$1" "$2" "$3"
    failures=$((failures + 1))
  fi
}
status() { curl -sS -o /dev/null -w '%{http_code}' "$@"; }

visibility=$(gh api "repos/$repo" --jq .visibility)
check "$repo is private" private "$visibility"

# A 1x1 PNG.
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAQH/4HVt2QAAAABJRU5ErkJggg==' |
  base64 -d >"$work/probe.png"
markdown=$("$pr_images" --repo "$repo" --alt probe "$work/probe.png")
blob_url=$(sed -E 's/^!\[[^]]*\]\((.*)\)$/\1/' <<<"$markdown")
commit=$(sed -E 's#.*/blob/([0-9a-f]{40})/.*#\1#' <<<"$blob_url")
path=$(sed -E 's#.*/blob/[0-9a-f]{40}/(.*)\?raw=true$#\1#' <<<"$blob_url")
raw_url="https://github.com/$repo/raw/$commit/$path"
rawgh_url="https://raw.githubusercontent.com/$repo/$commit/$path"
echo "uploaded $blob_url"

# 1. The bot can read it.
bot=$("$HOME/.local/bin/gh-app-token")
code=$(status -H "Authorization: token $bot" "$rawgh_url")
check "bot token reads raw.githubusercontent.com" 200 "$code"

# 2. Anonymous requests can't.
for url in "$blob_url" "$raw_url" "$rawgh_url"; do
  code=$(status -L "$url")
  check "anonymous ${url%%/"$owner"/*}/…/${url##*/}" 404 "$code"
done

# 3. A valid token with no access to the repo can't either.
now=$(date +%s)
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
header=$(printf '{"alg":"RS256","typ":"JWT"}' | b64url)
payload=$(printf '{"iat":%d,"exp":%d,"iss":"Iv23liVUYprNe9D2U9VP"}' $((now - 60)) $((now + 300)) | b64url)
signature=$(printf '%s.%s' "$header" "$payload" |
  openssl dgst -sha256 -sign "$HOME/.config/agent-github/dgc-agent.pem" | b64url)
jwt="$header.$payload.$signature"
app=(-H "Authorization: Bearer $jwt" -H "Accept: application/vnd.github+json")
installation=$(curl -fsS "${app[@]}" "https://api.github.com/users/$owner/installation" | jq -r .id)
scoped=$(jq -n --arg r "$other" '{repositories: [$r], permissions: {contents: "read"}}' |
  curl -fsS -X POST "${app[@]}" --data @- "https://api.github.com/app/installations/$installation/access_tokens" |
  jq -r .token)
code=$(status -H "Authorization: token $scoped" "https://api.github.com/repos/$owner/$other")
check "scoped token reads its own repo $owner/$other (control)" 200 "$code"
code=$(status -H "Authorization: token $scoped" "$rawgh_url")
check "scoped token without access: raw.githubusercontent.com" 404 "$code"
code=$(status -H "Authorization: token $scoped" "https://api.github.com/repos/$repo/contents/$path?ref=$commit")
check "scoped token without access: contents API" 404 "$code"

# 4. No Camo copy: the rendered <img> keeps the github.com URL.
html=$(jq -n --arg t "$markdown" --arg c "$repo" '{text: $t, mode: "gfm", context: $c}' |
  gh api markdown --input -)
src=$(grep -oE '<img [^>]*src="[^"]*"' <<<"$html" | sed -E 's/.*src="([^"]*)"/\1/')
check "rendered image is not proxied through Camo" "$blob_url" "$src"

# 5. Not a branch, and not fetched by a default clone.
branch=$(status -H "Authorization: token $bot" "https://api.github.com/repos/$repo/branches/agent-assets/main")
check "agent-assets/main is not a branch" 404 "$branch"
git clone -q --no-checkout --filter=blob:none "https://github.com/$repo.git" "$work/clone"
fetched=$(git -C "$work/clone" for-each-ref refs/agent-assets | wc -l | tr -d ' ')
check "default clone fetches no refs/agent-assets" 0 "$fetched"
remote=$(git -C "$work/clone" ls-remote origin refs/agent-assets/main | wc -l | tr -d ' ')
check "the ref exists on the remote (control)" 1 "$remote"

# 6. Optional: pushes to refs/agent-assets/* start no workflow runs.
if ((ci)); then
  workflow=$'name: agent-assets probe\non: push\njobs:\n  probe:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo probe\n'
  wf_blob=$(jq -n --arg c "$workflow" '{content: $c, encoding: "utf-8"}' |
    gh api "repos/$repo/git/blobs" --input - --jq .sha)
  tree=$(jq -n --arg b "$wf_blob" '{tree: [{path: ".github/workflows/probe.yml", mode: "100644", type: "blob", sha: $b}]}' |
    gh api "repos/$repo/git/trees" --input - --jq .sha)
  tag=$(openssl rand -hex 3)
  sha_ref=$(gh api "repos/$repo/git/commits" -f tree="$tree" -f message="agent-assets CI probe (ref) $tag" --jq .sha)
  sha_branch=$(gh api "repos/$repo/git/commits" -f tree="$tree" -f message="agent-assets CI probe (branch) $tag" --jq .sha)
  # cleanup() deletes these probe refs even if a later step fails.
  probe_refs+=("refs/agent-assets/ci-probe-$tag")
  gh api "repos/$repo/git/refs" -f ref="refs/agent-assets/ci-probe-$tag" -f sha="$sha_ref" >/dev/null
  probe_refs+=("refs/heads/agent-assets-ci-probe-$tag")
  gh api "repos/$repo/git/refs" -f ref="refs/heads/agent-assets-ci-probe-$tag" -f sha="$sha_branch" >/dev/null
  runs_ref=0 runs_branch=0
  for _ in $(seq 1 12); do
    sleep 10
    runs_branch=$(gh api "repos/$repo/actions/runs?head_sha=$sha_branch" --jq .total_count)
    runs_ref=$(gh api "repos/$repo/actions/runs?head_sha=$sha_ref" --jq .total_count)
    ((runs_branch > 0)) && break
  done
  for id in $(gh api "repos/$repo/actions/runs?head_sha=$sha_branch" --jq '.workflow_runs[].id'); do
    gh api -X POST "repos/$repo/actions/runs/$id/cancel" >/dev/null 2>&1 || :
  done
  check "push workflow ran for the branch (control)" yes "$( ((runs_branch > 0)) && echo yes || echo no)"
  check "push workflow did not run for refs/agent-assets/*" 0 "$runs_ref"
fi

if ((failures)); then
  echo "$failures check(s) failed" >&2
  exit 1
fi
echo "all checks passed"
