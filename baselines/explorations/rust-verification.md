# Rust verification tools (exploration)

Covers Miri, loom, Kani and the tools around them, for repos built on the
[Rust baseline](../rust/README.md). That baseline forbids `unsafe` and uses
proptest, and every tool here needs a trigger to earn its place.

Status: **none is a default.** Checked on 2026-12-09 from each project's
docs, releases and source, and from an evaluation of one of our repos (a Rust
CLI that forbids `unsafe`, with a store, parallel image comparison and a
lease protocol). The verdicts in the [worked example](#worked-example) come
from reading that code and testing against it. Run times are estimates: none
of these tools was installed for the evaluation.

Versions checked: loom 0.7.3, shuttle 0.9.11, Kani 0.68.0 (pins
`nightly-2026-08-21`), cargo-careful 0.4.10, bolero 0.13.7, cargo-fuzz
0.13.2. Check them again when adopting.

## The short version

- **Without `unsafe`, Miri mostly tests other people's code.** It finds
  undefined behavior, which safe Rust can't cause. What it reaches in a
  `forbid(unsafe_code)` workspace is the dependencies' `unsafe`, and often
  not even the code that ships. Crates that detect CPU features at run time
  usually take their portable path under Miri. Add it with the first
  `unsafe` block of your own.
- **loom pays off on a protocol, not a primitive.** Code that only uses
  `Mutex`, channels, rayon or tokio gains little. A protocol that makes
  separate calls on a shared store is a good target: write a marker, then
  check, or compare-and-swap a lock. Its safety depends on the order of the
  calls, and ordinary tests run them one at a time. Reorder one step and
  sequential tests still pass; a loom model should fail.
- **Try exhaustive tests before Kani.** For a function over small inputs, a
  plain `#[test]` that enumerates every input up to a bound proves the same
  thing in milliseconds on stable. Kani earns its own toolchain and job only
  when the inputs are too many to enumerate. The code also has to avoid
  floats, `format!`, hash maps and threads, which make proofs slow or
  impossible.
- **Fuzz parsers on a schedule, never as a PR gate.** A fuzzer finds new
  inputs over hours, not on every push.

## Switch when

| Trigger | Add |
|---|---|
| A crate's first `unsafe` block | [Miri](#miri) on that crate's tests |
| FFI | [cargo-careful](#the-others) with AddressSanitizer for the FFI tests; Miri for the Rust side |
| A concurrent protocol over a trait | [loom](#loom) against an in-memory fake, in the normal test job |
| Hand-written synchronization | [loom](#loom) behind a crate-specific cfg, or shuttle, in a job of its own |
| Bounded inputs too many to enumerate that must all be proven | [Kani](#kani), after exhaustive tests and proptest fall short |
| A parser of untrusted input | [cargo-fuzz or bolero](#the-others) on the weekly schedule |

## Miri

Miri interprets the test binaries and reports undefined behavior: invalid
pointer use, aliasing violations (Stacked or Tree Borrows), uninitialized
reads, data races and leaks. It is 10 to 1,000 times slower than a native
run and can't do everything a test does:

- **No FFI.** `-Zmiri-native-lib` exists but is experimental.
- **No spawned processes or sockets.** Mark those tests
  `#[cfg_attr(miri, ignore = "spawns a process")]`.
- **Host access is isolated.** Monotonic time (`Instant`) and randomness are
  faked deterministically. Reading files or the wall clock (`SystemTime`)
  aborts the test unless `MIRIFLAGS=-Zmiri-disable-isolation` is set.
- **proptest needs two changes.** Lower `cases` under `cfg!(miri)`, and set
  `failure_persistence: None`. Persistence reads and writes a regressions
  file at the start of every proptest, so under isolation every one of them
  aborts without it.
- **A thread pool that never exits is reported as a leak.** rayon's global
  pool is one; `-Zmiri-ignore-leaks` silences it, along with every real leak.

Recipes for the justfile. The nightly is pinned by date in one variable,
because Dependabot doesn't bump it, and CI reads it from there. `-p` is
deliberate here: Miri runs only the crates that have `unsafe`.

```just
# Undefined behavior in the crates that use unsafe. Bump the date on purpose,
# about once a quarter.
miri_toolchain := "nightly-2026-12-01"

# The pinned nightly, for CI's cache keys.
miri-toolchain:
    @echo {{miri_toolchain}}

miri-setup:
    rustup toolchain install {{miri_toolchain}} --profile minimal --component miri

miri: miri-setup
    cargo +{{miri_toolchain}} miri test -p replace-me-core --locked
```

**Where it runs.** The template's rule is that `just verify` runs what PR CI
runs, so the choice is one or the other:

- **Fast enough for every handoff** (roughly a minute or less): add `miri`
  to `verify` and the job to the `ci` job's `needs`, with the draft gate the
  template's other PR jobs use.
- **Slower:** keep it out of both, and run it on `main` and the weekly
  schedule like `advisories`, with
  `if: ${{ github.event_name != 'pull_request' }}`. Add a Traps line to the
  stack file saying a failure first shows up on `main`.

A job sketch for the second case. Installing the nightly before
`rust-cache` matters: rust-cache keys on the toolchains installed when it
restores. Without that order, bumping the date wouldn't change the key, and
`main` would rebuild every time without saving.

```yaml
  # Undefined behavior in the crates that use unsafe, on main and weekly. A
  # job of its own: it needs the nightly, builds its own sysroot, and can't
  # run the CLI's process-spawning tests.
  miri:
    if: ${{ github.event_name != 'pull_request' }}
    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-26.04' }}
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: jdx/mise-action@3277a0f272901982804abc53abd93520db809be4 # v5.4.0
      - run: just miri-setup
      - uses: Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0 # v2.9.3
        with:
          save-if: ${{ github.ref == 'refs/heads/main' }}
      - run: just miri
```

- **Caching:** don't add sccache, because Miri wraps rustc. To skip
  rebuilding the sysroot, cache `~/.cache/miri` with `actions/cache/restore`
  and `actions/cache/save`
  (`@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0`). Key it on the
  output of `just miri-toolchain`, so the date still lives in one place.
- **Upstream findings:** Miri can report undefined behavior in a dependency.
  All you can do then is report it upstream, so a scheduled Miri job can go
  red with nothing to fix in your own code.

## loom

loom runs a test many times, through its own `Mutex`, atomics and `thread`.
By default it explores every interleaving. With `LOOM_MAX_PREEMPTIONS` set,
it stops at that many preemptions per run, which keeps larger models
tractable.

**For a protocol over a trait,** keep production code unchanged:

- Add `loom` to `[workspace.dependencies]` and take it as a dev-dependency.
  For async functions, enable its `futures` feature
  (`loom = { version = "0.7", features = ["futures"] }`): loom has no
  default features, and `loom::future` exists only with that one.
- Write an in-memory fake of the trait. Each method takes one
  `loom::sync::Mutex` for the length of the operation.
- Drive the real functions on `loom::thread`s, under
  `loom::future::block_on` when they are async.
- Assert the invariant in each model, such as "an upload and a cleanup never
  both proceed" or "at most one of two lock attempts wins".

The models need no cfg and run in the normal test job. A model with two
threads and a handful of store calls should finish in well under a second.
If one grows, set `LOOM_MAX_PREEMPTIONS` in that job. Prove each model
catches something: in a throwaway commit, swap the order of two calls in the
protocol and watch the model fail. If the protocol reads the real clock,
seed the fake with a lease that has already expired rather than waiting.

**For hand-written synchronization,** swap the primitives at compile time.
Use a cfg of the crate's own, as crossbeam does with `crossbeam_loom`, not
plain `loom`. `RUSTFLAGS` reaches every crate in the build, and some common
dependencies, such as concurrent-queue and tokio, change their code under
plain `cfg(loom)` and then fail to build.

- Add `loom` to `[workspace.dependencies]` in the root `Cargo.toml`. Then,
  in the crate, declare
  `[target.'cfg(replace_me_loom)'.dependencies] loom.workspace = true`. It
  has to be a dependency, not a dev-dependency, because library code imports
  it.
- Import `loom::sync` under `cfg(replace_me_loom)` and `std::sync`
  otherwise.
- Start the model file, such as `tests/loom.rs`, with
  `#![cfg(replace_me_loom)]`. Without it, the normal test and clippy runs
  compile it without loom and fail.
- Under `[workspace.lints.rust]`, add
  `unexpected_cfgs = { level = "warn", check-cfg = ['cfg(replace_me_loom)'] }`.
- Run the models scoped to the crate:
  `cargo test -p replace-me-core --test loom`, with
  `RUSTFLAGS: --cfg replace_me_loom` and `LOOM_MAX_PREEMPTIONS: 3`. Don't
  add `--release`: the template's release profile uses LTO and strips
  symbols, which slows the build and empties failure backtraces.
  rust-cache already gives the job its own key, because it hashes the job
  and `RUSTFLAGS`.
- Place it the way Miri is placed: a `just loom` recipe in `verify` and the
  job in the `ci` job's `needs` if it runs in about a minute, otherwise on
  `main` and the weekly schedule only.

**What loom can't model:** rayon's pool, tokio's runtime, OS-level locks,
other processes, or a store's own consistency. A model of a protocol over
a fake assumes the real store is linearizable. When the code is too large
for loom to explore, [shuttle](https://github.com/awslabs/shuttle) tests the
same kind of code with randomized and PCT schedules, and supports async.

## Kani

Kani is a bounded model checker. A `#[kani::proof]` harness with
`kani::any()` inputs proves that no input within the bounds panics,
overflows, indexes out of bounds or breaks an assertion. It is strongest on
small pure functions: index and length arithmetic, a binary decoder, the
invariants an `unsafe` block relies on.

- **Toolchain:** Kani ships its own pinned nightly; 0.68.0 pins
  `nightly-2026-08-21`. Check that it builds the workspace's `rust-version`
  before writing harnesses. Releases cover x86_64 and arm64 Linux and macOS.
- **Install:**
  `cargo install --locked kani-verifier --version 0.68.0 && cargo kani setup`,
  with `~/.kani` cached.
  - This is an exception to [the tools rule](../rust/README.md#the-defaults),
    which pins prebuilt binaries through mise. A `github:` entry could fetch
    the bundle, but `cargo kani setup` still has to install Kani's own
    nightly and toolchain.
  - Note the exception in the stack ADR and in a comment beside the install
    line.
- **CI:** don't use `model-checking/kani-github-action`. It runs
  `dtolnay/rust-toolchain@stable` unpinned inside it, which breaks the
  full-SHA pin rule. Run Kani in its own job on `main` and the weekly
  schedule, with a firm `timeout-minutes`.
- **Code:** put harnesses behind `cfg(kani)`. Kani sets that cfg itself, but
  rustc doesn't know it, so declare it under `[workspace.lints.rust]`:
  `unexpected_cfgs = { level = "warn", check-cfg = ['cfg(kani)'] }`. With
  loom models too, both cfgs go in the one `check-cfg` list.
- **Avoid:** floats, `format!`, hash maps, threads and loops without a small
  `#[kani::unwind]` bound. Stub functions that format errors. Harness
  semantics have changed between releases, so pin the version.
- **Fallback:** if a harness needs heavy stubbing to finish, an exhaustive
  test over smaller bounds, or a proptest, is usually the better trade.

## The others

- **cargo-careful** builds the standard library with debug assertions and
  extra checks, on a nightly. It is cheaper than Miri, runs the real code and
  can call FFI.
  - For FFI-heavy crates, run `cargo +<pinned nightly> careful test
    -Zcareful-sanitizer --target x86_64-unknown-linux-gnu`, which adds
    AddressSanitizer to both the careful standard library and your code.
    Sanitizing is experimental, and it needs an explicit `--target`, even
    the host's, for crates that use procedural macros (clap, serde and
    thiserror derives).
  - It supports nightlies from about the last three months, so bump its
    version together with the nightly.
- **cargo-fuzz** is libFuzzer for Rust, and it needs a nightly: use the same
  pinned one.
  - Run it on the weekly schedule for parsers of untrusted input.
  - Its targets live in a separate `fuzz/` crate, and `cargo fuzz init`
    ignores its `corpus` and `artifacts` folders in Git. To replay crashes
    in the normal test job, copy each one from `fuzz/artifacts/<target>/`
    into a committed folder, such as the parser crate's
    `tests/fuzz-regressions/`. Then add a `#[test]` that walks that folder
    and calls the parser.
- **bolero** runs one harness as a property test, a libFuzzer or AFL target,
  or a Kani proof. Its harnesses replay their corpus under plain
  `cargo test`, so no replay test is needed. Pick it when a parser deserves
  both fuzzing and a proof.
- **Installing them:** pin cargo-careful and cargo-fuzz through mise's
  `github:` backend, like cargo-shear. Both publish x86_64 builds only, for
  Linux and macOS.
  - A `CI_RUNNER` that points at an arm64 runner breaks the install.
  - On Apple Silicon, cargo-careful runs under Rosetta. cargo-fuzz there
    builds for x86_64 unless you pass `--target aarch64-apple-darwin`.
  - The alternative is `cargo install` locally, recorded as an exception.

## Worked example

From the evaluation of one of our Rust CLI repos, which forbids `unsafe`:

- **loom: one target found.** The repo keeps uploads and cleanup apart with
  a write-then-check lease protocol over its store trait. Each side writes
  its own marker, then checks for the other. Swapping either order would let
  both proceed and lose data. Every existing test still passed with the
  order swapped, because they run the calls one at a time. A loom model over
  an in-memory fake, with no cfg, is the planned fix. It was filed as the
  repo's only adoption, and its acceptance test is the same order swap.
- **Kani: no target survived review.**
  - A dynamic-programming kernel looked like a candidate, but its feared
    failures turned out impossible. The real gap, narrow bands that no
    caller used, takes an exhaustive test over tiny inputs.
  - A ZIP parser of trusted input could only panic. A proptest and three
    missing unit tests cover it more cheaply.
  - Parsers that format errors or use hash maps would have needed stubs.
- **Miri: not worth a job.**
  - Most suites spawn processes, open sockets or call native code.
  - The dependencies' `unsafe` it could reach ran their portable fallbacks,
    not the SIMD paths that ship.
  - The parallel engine's thread pool forced leak checking off.
  - The one viable scope, the image engine's unit tests, is at best a
    one-off local run.

## Sources

- Miri: [rust-lang/miri](https://github.com/rust-lang/miri)
- loom: [tokio-rs/loom](https://github.com/tokio-rs/loom)
- shuttle: [awslabs/shuttle](https://github.com/awslabs/shuttle)
- Kani: [model-checking/kani](https://github.com/model-checking/kani) and
  [kani-github-action](https://github.com/model-checking/kani-github-action)
- cargo-careful: [RalfJung/cargo-careful](https://github.com/RalfJung/cargo-careful)
- bolero: [camshaft/bolero](https://github.com/camshaft/bolero)
- cargo-fuzz: [rust-fuzz/cargo-fuzz](https://github.com/rust-fuzz/cargo-fuzz)
