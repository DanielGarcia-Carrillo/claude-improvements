# Rust baseline

For developer tools: CLIs and the libraries behind them, built mostly by
agents. The bar is that the compiler, clippy and the tests catch a mistake
before review does, and say how to fix it. [`template/`](template/) is a
working workspace that passes `just verify`;
[`CLAUDE.stack.md`](CLAUDE.stack.md) is the Rust part of the new repo's agent
file.

Versions and statuses were checked on 2026-10-20; the verification rows in
[Add when needed](#add-when-needed) on 2026-12-09.

## Using it

1. Ask the [kickoff questions](../general/kickoff.md) (CLI or library,
   distribution, platforms, published or not).
2. Copy `template/` and `../general/files/` into the new repo. Every
   placeholder spells "replace me": `replace-me` in the crate folders,
   package names, `[workspace.dependencies]`, the CLI test and `repository`
   in `Cargo.toml`, and `replace_me_core` in `use` paths.
   `git grep --untracked -niE 'replace[-_ ]?me([^a-z]|$)'` lists what's left, and CI
   fails while any remain.
   Run `git init -b main` if this is not already a Git repository.
3. `mise install && cargo generate-lockfile && just bootstrap`. Requirements like `"4.6.7"`
   are carets (`^4.6.7`), and the template has no lockfile, so this resolves
   the newest compatible releases.
4. Take new majors too: set `rust-toolchain.toml` to the current stable
   (`rustup check`; not `mise up`, which also upgrades global tools and
   prunes the versions it replaces), run
   `mise exec cargo:cargo-edit@latest -- cargo upgrade --incompatible` (mise
   fetches cargo-edit for that one run), then `just verify`. If a major
   breaks verify, revert that one and note it in the stack ADR. Commit
   `Cargo.lock`: this is a binary.
5. Build `CLAUDE.md` from [`CLAUDE.template.md`](../general/CLAUDE.template.md)
   plus [`CLAUDE.stack.md`](CLAUDE.stack.md); `ln -s CLAUDE.md AGENTS.md`.
6. Point agents at Microsoft's
   [Pragmatic Rust Guidelines for agents](https://microsoft.github.io/rust-guidelines/agents/all.txt)
   (one file, about 34k tokens) for review-only rules the lints can't check.

Pre-commit uses Lefthook (pinned in `mise.toml`) on staged files only, with
independent jobs in parallel and formatter fixes re-staged. Spelling runs
after fixes on the same files. typos checks
American English spelling. Run
`just bootstrap` in every clone to install hooks. rustfmt uses the 2024
edition from `rustfmt.toml` and does not follow unstaged modules. Clippy stays
in `just verify` and CI.

The target is under five seconds after installing dependencies. A commit with
no matching files skips the corresponding jobs. `git commit --no-verify`
bypasses hooks; full verify and CI remain required. If installation reports a
configured `core.hooksPath`, follow the deliberate recovery steps in
[Git hook setup](../general/infra.md#git-hook-setup); setup never forces or
resets an existing hook path automatically.

## The defaults

| Area | Default | Why |
|---|---|---|
| Toolchain | Rust 1.99.1 pinned in `rust-toolchain.toml`, edition 2024, resolver 3 | Every checkout and CI build the same; resolver 3 respects `rust-version` |
| MSRV (minimum supported Rust version: the oldest compiler a crate promises to build on) | `rust-version` equals the pinned channel for binary-only tools | Libraries published to crates.io sit two or three releases behind and add an MSRV job |
| Layout | Virtual workspace: `crates/<tool>` (thin bin) + `crates/<tool>-core` (lib) | Logic is testable without spawning a process, doctests have a library, print and exit lint exceptions stay in one module |
| Lints | rustc + clippy `all` and `pedantic`, plus restriction lints chosen for agent failure modes (`unwrap_used`, `todo`, `print_stdout`, `allow_attributes`, `map_err_ignore`, `let_underscore_must_use` …), and rustdoc's. Doctests deny warnings too (`#![doc(test(attr(deny(warnings))))]`) | Each lint names the problem and usually the fix; `#[expect(…, reason)]` instead of `#[allow]`, which clippy and a source check in `just lint` and CI reject. `just lint` also fails a crate that doesn't take the workspace lints |
| Shell quality | ShellCheck with six optional safety checks, shfmt (two spaces, indented case branches), and actionlint (with yq for composite actions), pinned by mise | Catches masked failures and ambiguous conditions; checks hidden scripts and the shell in workflows and composite actions in verify. Format staged shell files before linting and spelling |
| Release profile | `overflow-checks = true`, thin LTO, one codegen unit, stripped symbols | Integer overflow panics instead of wrapping into a wrong answer |
| Warnings | `CARGO_BUILD_WARNINGS=deny` in `just` and CI | Fails on warnings without the cache misses of `RUSTFLAGS=-D warnings` |
| Errors (lib) | `thiserror` enum with stable `code()` and `hint()`, cause as `#[source]` | Machine-matchable, actionable, no duplicated messages |
| Errors (bin) | `main() -> ExitCode`, one output module | `main() -> Result` prints Debug output and always exits 1 |
| CLI | clap 4 derive; `--json` prints exactly one envelope; exit 0 / 1 findings / 2 error. Exit 1 is whatever the kickoff names, such as warnings for a converter | Agents and scripts parse stdout and branch on codes |
| Logging | `tracing` to stderr, `RUST_LOG` filter | stdout stays the result |
| Tests | nextest (+ `cargo test --doc`), insta-cmd CLI snapshots, proptest | Fast, isolated, contract-shaped; flaky tests fail even when a retry passes |
| Supply chain | cargo-deny (licenses, bans, sources; advisories on main and weekly, or `just deny-all`), cargo-shear | Unused and duplicate dependencies fail; a new advisory doesn't block an unrelated PR |
| Tasks | `just` | One `just verify` that runs the checks PR CI runs |
| Tools | mise pins just, nextest, cargo-deny, cargo-shear, cargo-insta as prebuilt binaries; CI installs them from the same `mise.toml` | Same versions locally and in CI, and no tool compiles from source |
| CI | GitHub Actions, SHA-pinned; `rustup toolchain install` reads the toolchain file; Swatinem/rust-cache; sccache in the test job (Actions cache backend; `main` writes, PRs read); jdx/mise-action for the tools. Draft PRs skip lint and test; marking a PR ready runs them | Linux only by default; a draft push runs only the short `ci` job until someone marks the PR ready. rust-cache restores dependencies but not the workspace's own crates, which sccache serves, so a PR that changed one crate recompiles little else. Lint gets no sccache: clippy and rustdoc emit metadata only, which it can't cache; add macOS and Windows test legs only for tools shipped there |

## Add when needed

| Need | Add |
|---|---|
| Published library | `cargo-semver-checks` in CI, `avoid-breaking-exported-api = true` in clippy.toml, `missing_docs` stays, an MSRV job, `expect_used` lint |
| Releases with prebuilt binaries | `dist` (cargo-dist) for installers and GitHub releases; `release-plz` for versions, changelog and crates.io |
| Source-span diagnostics (parsers, config files) | `miette` or `annotate-snippets` for labeled spans; keep codes and hints |
| An error type of the binary's own, with context chains | `anyhow` with `.with_context(…)` at I/O boundaries; the reporter downcasts to the core error for its code |
| Feature flags | `cargo hack --feature-powerset check` in CI |
| `unsafe` in the crate's own code (raw pointers, `transmute`, `unsafe impl Send` or `Sync`) | Lower the workspace's `unsafe_code` from `forbid` to `deny`, which every crate inherits, and keep `#![forbid(unsafe_code)]` at the top of the crates that stay safe. Add `#[expect(unsafe_code, reason = "…")]` at each site and `multiple_unsafe_ops_per_block` (`undocumented_unsafe_blocks` is already on). Run Miri on that crate's tests ([Miri](../explorations/rust-verification.md#miri)) |
| `unsafe` for FFI | The same lints. Miri can't run FFI tests (its native-library support is experimental), so run them under `cargo careful` with AddressSanitizer on a pinned nightly, and keep Miri for the Rust side ([cargo-careful](../explorations/rust-verification.md#the-others)) |
| A concurrent protocol over a trait (leases, claim-then-check, compare-and-swap on a store) | `loom` as a dev-dependency, driving the real functions against an in-memory fake of the trait. No `cfg(loom)`, so it runs in the normal test job ([loom](../explorations/rust-verification.md#loom)) |
| Hand-written synchronization (atomics, a custom lock or queue) | `loom` models behind a crate-specific cfg in a job of their own, or `shuttle` when the code is too big for loom to explore ([loom](../explorations/rust-verification.md#loom)) |
| Bounded inputs that must all be proven correct (index arithmetic, a binary decoder) | An exhaustive small-input `#[test]` or a proptest first; Kani proofs behind `cfg(kani)` only when the inputs are too many to enumerate ([Kani](../explorations/rust-verification.md#kani)) |
| A parser of untrusted input | `cargo-fuzz` on a pinned nightly and the weekly schedule, not as a PR gate, plus a test that replays the saved crashes; or `bolero`, whose harness also runs as an ordinary test ([fuzzing](../explorations/rust-verification.md#the-others)) |
| Async or network I/O | tokio with only the features used; a decision recorded in an ADR |
| Coverage, mutation testing | cargo-llvm-cov, cargo-mutants |

## Coverage

`just verify` and CI enforce 80% overall line coverage and 90% coverage of
changed executable lines using `coverage-policy.toml`. The LLVM report
covers workspace source exercised by nextest. Stable Rust runs doctests
separately. `just coverage` writes HTML to `coverage/rust-html/`; `just test`
runs the tests without instrumentation. Set `COVERAGE_BASE` to compare
against a specific parent. CI uses the PR target SHA or the preceding commit
on main.

## Debug information in Rust CI

Default routine hosted Rust checks and tests to `line-tables-only` when
the toolchain supports it (Rust 1.71+). Set it on the affected job before
restoring the cache or running Cargo, not in the repository-wide profiles:

```yaml
env:
  CARGO_PROFILE_DEV_DEBUG: line-tables-only
  CARGO_PROFILE_TEST_DEBUG: line-tables-only
```

[Line tables](https://doc.rust-lang.org/cargo/reference/profiles.html#debug)
preserve file and line locations for backtraces. Full debug information is
useful when a job saves binaries for debugger or core dump analysis that
needs types, local variables or function parameters. Keep it in those
diagnostic jobs, and leave local builds and release symbol policies alone.
For a custom Cargo profile, use its corresponding profile override.

When several required feature configurations share a job, measure free
space on the target filesystem and the size of the actual Cargo target
directory before each build and after the last one, including on failure.
Keep full-debug artifacts out of the new cache namespace: if the cache
does not already key on profile settings, version its key. Check free space
on a hosted runner without dropping test configurations, assertions or
time budgets.

## Sources

- Microsoft [Pragmatic Rust Guidelines](https://microsoft.github.io/rust-guidelines/guidelines/checklist/index.html),
  including the AI section (single item paths, no meta design docs, no
  tautological tests, Rust-shaped APIs).
- [Rust API Guidelines checklist](https://rust-lang.github.io/api-guidelines/checklist.html).
- The agent files of ruff, uv, oxc, biome and rust-analyzer: exact verify
  commands, no panics or lint suppression, snapshot discipline, narrow tests
  first.
