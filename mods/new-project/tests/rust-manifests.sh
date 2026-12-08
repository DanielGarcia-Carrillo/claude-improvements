#!/usr/bin/env bash
# Run with the generated Rust project's mise tools, in a scratch workspace.
set -euo pipefail
fixture=$1
mkdir -p "$fixture/scripts" "$fixture/crates/app/src" "$fixture/support crate/src"
cp justfile "$fixture"
cp scripts/check-manifests.sh "$fixture/scripts"
cd "$fixture"
touch crates/app/src/lib.rs 'support crate/src/lib.rs'
cat >Cargo.toml <<'TOML'
[workspace]
members = ["crates/*"]
resolver = "3"
[workspace.dependencies]
util = { package = "helper", path = "support crate" }
[workspace.lints.rust]
unsafe_code = "forbid"
TOML
cat >'support crate/Cargo.toml' <<'TOML'
[package]
name = "helper"
version = "0.1.0"
edition = "2024"
[features]
fast = []
[lints]
  workspace = true
TOML
cat >crates/app/Cargo.toml <<'TOML'
[package]
name = "app"
version = "0.1.0"
edition = "2021"
[lints]
workspace = true
TOML
cp crates/app/Cargo.toml member.toml
# Rust 2021 also accepts the legacy underscored dependency table names.
for section in dependencies dev-dependencies build-dependencies dev_dependencies build_dependencies "target.'cfg(windows)'.dependencies"; do
  {
    cat member.toml
    printf '[%s.util]\nworkspace = true\nfeatures = ["fast"]\n' "$section"
  } >crates/app/Cargo.toml
  cargo generate-lockfile --offline
  just lints-inherited deps-inherited
  {
    cat member.toml
    printf '[%s.util]\npackage = "helper"\npath = "../../support crate"\n' "$section"
  } >crates/app/Cargo.toml
  if just deps-inherited >check.log 2>&1; then
    echo "Accepted direct dependency in $section" >&2
    exit 1
  fi
  grep -Fxq util check.log
done

# The inline form must reject the direct alias and accept the inherited form.
{
  cat member.toml
  printf '[dependencies]\nutil = { package = "helper", path = "../../support crate" }\n'
} >crates/app/Cargo.toml
cargo generate-lockfile --offline
if just deps-inherited >check.log 2>&1; then
  echo "Accepted direct inline dependency util" >&2
  exit 1
fi
grep -Fq '/crates/app/Cargo.toml: inherit these dependencies' check.log
grep -Fxq util check.log
{
  cat member.toml
  printf '[dependencies]\nutil = { workspace = true, features = ["fast"] }\n'
} >crates/app/Cargo.toml
cargo generate-lockfile --offline
just lints-inherited deps-inherited
echo "Inline alias util rejected and accepted after workspace inheritance"

# Cargo adds the local helper even though it does not match the members glob.
sed '/^\[lints\]/,$d' 'support crate/Cargo.toml' >helper.toml
mv helper.toml 'support crate/Cargo.toml'
if just lints-inherited >check.log 2>&1; then
  echo "Accepted an auto-discovered member without workspace lints" >&2
  exit 1
fi
grep -Fq 'support crate/Cargo.toml needs [lints] workspace = true' check.log
