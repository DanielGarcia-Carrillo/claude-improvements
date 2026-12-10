#!/bin/bash
# Run every mod's plugin tests (*.test.ts and *.test.tsx) with `claude plugin
# test`, using a pinned Claude Code so local runs and CI agree.
#
# Claude Code's npm package links its native binary in a postinstall script
# that npx and mise's npm backend don't run. This installs only the binary's
# platform package, with install scripts off, and runs that binary. It needs
# no Claude account.
set -euo pipefail

version=2.1.331 # at least two weeks old when pinned; bump deliberately

os=$(uname -s)
arch=$(uname -m)
case "$os-$arch" in
  Darwin-arm64) platform=darwin-arm64 ;;
  Darwin-x86_64) platform=darwin-x64 ;;
  Linux-x86_64) platform=linux-x64 ;;
  Linux-aarch64 | Linux-arm64) platform=linux-arm64 ;;
  *)
    echo "run-mod-tests: no Claude Code build for $os $arch" >&2
    exit 1
    ;;
esac

package="@anthropic-ai/claude-code-$platform"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/claude-improvements/claude-code-$version"
claude="$cache/node_modules/$package/claude"
if [[ ! -x $claude ]]; then
  echo "Installing $package@$version into $cache"
  npm install --silent --no-save --no-package-lock --ignore-scripts \
    --prefix "$cache" "$package@$version"
fi

cd "$(dirname "$0")/.."
ran=0
for mod in mods/*/; do
  tests=$(find "$mod" -name '*.test.ts*' -not -path '*/node_modules/*')
  [[ -n $tests ]] || continue
  echo "== ${mod%/}"
  "$claude" plugin test "$mod"
  ran=$((ran + 1))
done
echo "Ran the plugin tests of $ran mods with Claude Code $version"
