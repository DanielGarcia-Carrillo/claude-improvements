#!/bin/bash
# check-request.sh: refuse a request that doesn't name the calling repository.
# Reads METHOD, API_PATH, BODY and GITHUB_REPOSITORY; prints a workflow error
# annotation and exits 1 for a bad request.
set -euo pipefail
: "${METHOD?}" "${API_PATH?}" "${GITHUB_REPOSITORY?}"
BODY=${BODY:-}

fail() {
  echo "::error title=agent-github::$1"
  exit 1
}

case "$METHOD" in
  GET | POST | PATCH | PUT | DELETE) ;;
  *) fail "method must be GET, POST, PATCH, PUT or DELETE, not '$METHOD'" ;;
esac
path=${API_PATH#/}
if [[ $path != graphql && $path != "repos/$GITHUB_REPOSITORY/"* ]]; then
  fail "path must start with repos/$GITHUB_REPOSITORY/ or be graphql, not '$path'"
fi
# A compare path's BASE...HEAD is fine; a '.' or '..' path segment is not.
segments=${path%%\?*}
if [[ /$segments/ == */../* || /$segments/ == */./* ]]; then
  fail "path must not contain '.' or '..' segments"
fi
if [[ -n $BODY ]] && ! jq -e . >/dev/null 2>&1 <<<"$BODY"; then
  fail "body is not valid JSON"
fi
