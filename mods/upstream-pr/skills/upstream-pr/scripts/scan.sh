#!/usr/bin/env bash
# Scan a contribution for private information before it is pushed anywhere
# public: the lines each outgoing commit adds since BASE (a secret added in one
# commit and removed in the next is still pushed), its commit messages, the
# author and committer identities, every file name those commits touch, and
# any extra files named (a pull request description, pasted logs).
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
matched="$work/matched"
: >"$hits"

# Records are "where<TAB>text", one per line of scanned text.
# Every file name an outgoing commit adds, changes, copies or renames to, NUL
# separated so that names with tabs or newlines stay intact. A merge counts
# for what it holds that none of its parents did.
git log -z --diff-merges=dense-combined --format= --name-only --diff-filter=ACMR "$base"..HEAD |
  tr -s '\0' | sort -zu >"$names"

{
  # Added lines only, commit by commit: what the base already holds is not
  # this branch's doing, but every outgoing commit is published as it is. A
  # merge's combined diff has one marker column per parent: a line is the
  # merge's own when a column says + and none says -.
  git -c core.quotePath=false log --diff-merges=dense-combined --reverse --no-color --no-ext-diff \
    -p -U0 --format='%x01%h' "$base"..HEAD | awk '
    /^\001/ { sha = substr($0, 2); header = 1; next }
    /^diff --(git|cc|combined) / { header = 1; next }
    header && /^\+\+\+ / { file = substr($0, 5); sub(/^b\//, "", file); next }
    /^@@+ / {
      header = 0
      match($0, /^@+/)
      cols = RLENGTH - 1
      for (i = 2; i <= NF; i++) if ($i ~ /^\+/) { split($i, part, ","); line = substr(part[1], 2) + 0; break }
      next
    }
    !header && /^\\/ { next }
    !header {
      mark = substr($0, 1, cols)
      if (mark ~ /-/) next
      if (mark ~ /\+/) printf "%s:%d@%s\t%s\n", file, line, sha, substr($0, cols + 1)
      line += 1
    }
  '

  # File names are published too, whether or not the file holds text.
  while IFS= read -r -d '' path; do
    shown="${path//$'\t'/\\t}"
    shown="${shown//$'\n'/\\n}"
    printf 'name\t%s\n' "$shown"
  done <"$names"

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
  # Match the text only, never the location, then keep those records whole.
  cut -f2- "$records" | grep -n "$grep_opts" -- "$re" | cut -d: -f1 >"$matched" || status=$?
  [[ "$status" -le 1 ]] || die "cannot use the $kind pattern: $re"
  awk 'NR == FNR { want[$1]; next } FNR in want' "$matched" "$records" >"$subset"
  while IFS=$'\t' read -r where text; do
    rest="$text"
    if ! [[ "$rest" =~ $re ]]; then
      # grep and the shell read the pattern differently. Never copy the text,
      # which may hold the secret itself: point at the line instead.
      report "$kind" "$where" 'matches, but could not be isolated: read this line'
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
file_count=0
while IFS= read -r -d '' path; do
  ((file_count += 1))
  shown="${path//$'\t'/\\t}"
  shown="${shown//$'\n'/\\n}"
  name="${path##*/}"
  case "$name" in
    .env.example | .env.sample | .env.template | .env.dist) ;;
    .env | .env.* | *.pem | *.key | *.p12 | *.pfx | id_rsa | id_ed25519)
      report file "$shown" 'looks like credentials or local configuration'
      ;;
    .DS_Store | Thumbs.db | *.log | SESSION.md | NOTES.md | SCRATCH.md | PLAN.md)
      report file "$shown" 'looks like a local or working file'
      ;;
    *) ;;
  esac
  case "/$path" in
    */.claude/* | */.codex/* | */.cursor/* | */.vscode/* | */.idea/*)
      report file "$shown" 'agent or editor folder'
      ;;
    *) ;;
  esac
done <"$names"

# Every blob the push sends, including one a later commit removed. Submodule
# commits aren't objects here, so rev-list never lists them.
git rev-list --objects "$base"..HEAD |
  git cat-file --batch-check='%(objecttype) %(objectsize) %(rest)' >"$work/objects"
while read -r type size path; do
  if [[ "$type" = blob && "$size" -gt 1048576 ]]; then
    report file "$path" "large file, $((size / 1024)) KiB"
  fi
done <"$work/objects"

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
