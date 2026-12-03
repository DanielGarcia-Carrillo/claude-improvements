#!/usr/bin/env bash
set -euo pipefail

case ${1:-} in
  lints | deps) ;;
  *)
    echo "Usage: $0 {lints|deps}" >&2
    exit 2
    ;;
esac

# --no-deps returns only workspace packages, including auto-discovered path
# members. Inspect the original TOML because metadata expands inheritance.
cargo metadata --format-version 1 --no-deps --locked |
  yq -p json -o yaml -r -0 '.packages[].manifest_path' |
  while IFS= read -r -d '' manifest; do
    if [[ $1 == lints ]]; then
      if ! yq -p toml -o yaml -e '.lints.workspace == true' "$manifest" >/dev/null; then
        echo "$manifest needs [lints] workspace = true" >&2
        exit 1
      fi
    else
      direct=$(yq -p toml -o yaml -r '
        (., .target[]) |
        (.dependencies, ."dev-dependencies", ."build-dependencies", .dev_dependencies, .build_dependencies) |
        select(. != null) | to_entries[] |
        select(.value.workspace != true) | .key
      ' "$manifest")
      if [[ -n $direct ]]; then
        printf '%s: inherit these dependencies from [workspace.dependencies]:\n%s\n' "$manifest" "$direct" >&2
        exit 1
      fi
    fi
  done
