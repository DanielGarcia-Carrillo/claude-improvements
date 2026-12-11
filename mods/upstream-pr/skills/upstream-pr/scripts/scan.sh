#!/usr/bin/env bash
# Scan a contribution for private information before it is pushed anywhere
# public: the lines the branch adds since BASE, its commit messages, the
# author and committer identities, the changed file names, and any extra
# files named (a pull request description, pasted logs).
#
# Exit 0 when nothing is found, 1 when something is, 2 when it cannot run.
# It is a net for the common shapes, not proof that nothing private is there.
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
Usage: scan.sh [--deny REGEX]... BASE [FILE]...

  BASE          the upstream commit or ref the branch will be compared with
  FILE          extra text files to scan, such as the description
  --deny REGEX  also report matches of this extended regex, ignoring case:
                private project names, internal tracker keys and the like
EOF
  exit 2
}

die() {
  printf 'scan.sh: %s\n' "$1" >&2
  exit 2
}

deny=()
deny_count=0
while [[ "$#" -gt 0 ]]; do
  case "$1" in
    --deny)
      [[ "$#" -ge 2 ]] || usage
      deny[deny_count]="$2"
      ((deny_count += 1))
      shift 2
      ;;
    --)
      shift
      break
      ;;
    -*) usage ;;
    *) break ;;
  esac
done
[[ "$#" -ge 1 ]] || usage
base="$1"
shift

git rev-parse --verify --quiet "$base^{commit}" >/dev/null || die "not a commit: $base"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
records="$work/records"
subset="$work/subset"
hits="$work/hits"
names="$work/names"
: >"$hits"

# Records are "where<TAB>text", one per line of scanned text.
{
  # Added lines only: what the base already holds is not this branch's doing.
  git -c core.quotePath=false diff --no-color --no-ext-diff -U0 "$base"...HEAD | awk '
    /^diff --git / { header = 1; next }
    header && /^\+\+\+ / { file = substr($0, 5); sub(/^b\//, "", file); next }
    /^@@ / { header = 0; split($3, part, ","); line = substr(part[1], 2) + 0; next }
    !header && /^\+/ { printf "%s:%d\t%s\n", file, line, substr($0, 2); line += 1 }
  '

  git log --format='%x01%h%n%B' "$base"..HEAD | awk '
    /^\001/ { sha = substr($0, 2); next }
    { printf "commit %s\t%s\n", sha, $0 }
  '

  # Each identity once, however many commits carry it.
  git log --format='author%x09%an <%ae>%ncommitter%x09%cn <%ce>' "$base"..HEAD | sort -u

  for extra in "$@"; do
    [[ -f "$extra" ]] || die "no such file: $extra"
    awk '{ printf "%s:%d\t%s\n", FILENAME, FNR, $0 }' "$extra"
  done
} >"$records"

report() {
  printf '%s\t%s\t%s\n' "$1" "$2" "$3" >>"$hits"
}

# scan KIND REGEX [ALLOW] [nocase]: report each match of REGEX that ALLOW does
# not also match. grep narrows the records; the shell then takes each match.
scan() {
  local kind="$1" re="$2" allow="${3:-}" nocase="${4:-}"
  local grep_opts=-E status=0 where text rest match
  if [[ -n "$nocase" ]]; then
    grep_opts=-Ei
    shopt -s nocasematch
  fi
  grep "$grep_opts" -- "$re" "$records" >"$subset" || status=$?
  [[ "$status" -le 1 ]] || die "cannot use the $kind pattern: $re"
  while IFS=$'\t' read -r where text; do
    rest="$text"
    if ! [[ "$rest" =~ $re ]]; then
      # grep and the shell read the pattern differently: report the line whole.
      report "$kind" "$where" "${text:0:120}"
      continue
    fi
    while [[ -n "$rest" && "$rest" =~ $re ]]; do
      match="${BASH_REMATCH[0]}"
      [[ -n "$match" ]] || break
      rest="${rest#*"$match"}"
      if [[ -n "$allow" && "$match" =~ $allow ]]; then
        continue
      fi
      if [[ "$kind" = token ]]; then
        # Enough to find it, not enough to leak it into a log.
        match="${match:0:10}..."
      fi
      report "$kind" "$where" "$match"
    done
  done <"$subset"
  shopt -u nocasematch
}

scan email \
  '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}' \
  'noreply|no-reply|^git@|@(.*\.)?(example|invalid|test|localhost)(\.[a-z]+)?$|\.(png|jpe?g|gif|svg|webp|pdf)$'

scan token \
  'gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|(^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]{24,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{35}|glpat-[A-Za-z0-9_-]{20,}|npm_[A-Za-z0-9]{36}'

scan home-path \
  '(/Users|/home)/[A-Za-z0-9._-]+|[A-Za-z]:\\+Users\\+[A-Za-z0-9._-]+' \
  '[/\\](runner|user|username|yourname|someone|you|me|name|example|shared|ubuntu|vscode|node|app|circleci|git|linuxbrew)$' \
  nocase

scan phone \
  '(^|[^0-9A-Za-z.+-])(\+[0-9]{1,3}[ .-]?)?\(?[0-9]{3}\)?[ .-][0-9]{3}[ .-][0-9]{4}($|[^0-9A-Za-z-])'

scan session \
  'claude\.ai/(code|chat|share|public)/[A-Za-z0-9/_-]+|chatgpt\.com/(c|share|codex)/[A-Za-z0-9/_-]+|local_[0-9a-f]{8}-[0-9a-f]{4}|session_[0-9A-Za-z]{20,}|toolu_[0-9A-Za-z]{16,}|\.claude/(projects|worktrees|plans)/[^[:space:]"]+'

index=0
while [[ "$index" -lt "$deny_count" ]]; do
  scan deny "${deny[index]}" '' nocase
  ((index += 1))
done

# Files that rarely belong in someone else's project.
git -c core.quotePath=false diff --name-only --diff-filter=AMR "$base"...HEAD >"$names"
file_count=0
while IFS= read -r path; do
  ((file_count += 1))
  name="${path##*/}"
  case "$name" in
    .env.example | .env.sample | .env.template | .env.dist) ;;
    .env | .env.* | *.pem | *.key | *.p12 | *.pfx | id_rsa | id_ed25519)
      report file "$path" 'looks like credentials or local configuration'
      ;;
    .DS_Store | Thumbs.db | *.log | SESSION.md | NOTES.md | SCRATCH.md | PLAN.md)
      report file "$path" 'looks like a local or working file'
      ;;
    *) ;;
  esac
  case "/$path" in
    */.claude/* | */.codex/* | */.cursor/* | */.vscode/* | */.idea/*)
      report file "$path" 'agent or editor folder'
      ;;
    *) ;;
  esac
  size=$(git cat-file -s "HEAD:$path")
  if [[ "$size" -gt 1048576 ]]; then
    report file "$path" "large file, $((size / 1024)) KiB"
  fi
done <"$names"

line_count=$(wc -l <"$records")
line_count="${line_count//[[:space:]]/}"
if [[ ! -s "$hits" ]]; then
  printf 'Scan clean: %s lines of text and %s changed files against %s.\n' "$line_count" "$file_count" "$base"
  exit 0
fi

sort -u "$hits"
hit_count=$(sort -u "$hits" | wc -l)
hit_count="${hit_count//[[:space:]]/}"
printf '%s findings (kind, where, what). Fix each one or have the user accept it.\n' "$hit_count" >&2
exit 1
