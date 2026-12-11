# Python script coverage

`measure-python.py` measures line coverage of a folder of operational Python
scripts (release helpers, CI glue, data fixers) that are tested by running
`test-*.py` scripts rather than through pytest. It is a
[uv inline script](https://docs.astral.sh/uv/guides/scripts/) that pins
`coverage`, with its lockfile beside it.

It is opt-in: the scaffolder copies only `general/files/` and the stack's
`template/`, never this folder. Projects with a Python package should use the
[Python baseline](../../../python/README.md)'s pytest setup instead.

## What it checks

- Runs each test script under `coverage run` from the project root, with
  `patch = subprocess`, so scripts the tests start as child processes count.
- Keeps absolute paths in the raw traces. A test that runs a copy of a
  script from a fixture checkout credits the copy, not the real script.
- Combines the traces strictly and writes `python.json`, naming every source
  explicitly so files no test imports or runs are reported with zero hits.
- Fails when a test script fails, when the report's paths differ from the
  source inventory in either direction, when no test or source matches, and
  when no statement ran at all.
- Prints the total, then the least-covered files. In GitHub Actions it also
  appends the same as a table to the step summary (`GITHUB_STEP_SUMMARY`).

It reports; it sets no floor. Add one in the project once its coverage
supports it.

## Using it

1. Copy `measure-python.py` and `measure-python.py.lock` into the project,
   for example under `tools/coverage-python/`. Copy
   `test-measure-python.py` too if the project changes the collector. Don't
   fetch them from this repository in CI or local checks: a vendored copy
   needs no network, can't change under the project, and is updated by a
   reviewed copy like any other dependency.
2. Ignore the report folder: add `.cache/` (or the `--output-base` you pick)
   to `.gitignore`.
3. Run it from the project root with uv and Python 3.12 or newer:

   ```sh
   uv run --locked --script tools/coverage-python/measure-python.py
   ```

   `--locked` fails if the script's pin and its lock disagree, instead of
   re-resolving. Add the command to the project's local verify (justfile,
   `package.json` or `mise.toml` task) and to its CI job, where the step
   summary shows the least-covered files.

## Options

| Option | Default | Meaning |
|---|---|---|
| `--root DIR` | current directory | Checkout to measure; globs and report paths are relative to it |
| `--sources GLOB` | `scripts/*.py` | Measured scripts; repeatable; `**` recurses |
| `--tests GLOB` | `scripts/test-*.py` | Test scripts to run; repeatable. Tests are never measured |
| `--exclude-sources GLOB` | none | Drop matches from the measured scripts |
| `--exclude-tests GLOB` | none | Don't run matches as tests. They stay measured when `--sources` matches them, for a helper named like a test (`scripts/test-budget.py`) |
| `--output-base DIR` | `.cache/coverage` | Each run writes a new `python-*` folder here and prints its path |
| `--top N` | 10 | Least-covered files to list; 0 lists none |
| `--label NAME` | `Python` | Name in the printed total and step summary |

Symlinked files are skipped. A file reached through a symlinked folder is
measured under its real path, once, and a glob whose match resolves outside
the root is an error.

## Updating it

Change the collector here first, then copy it into each project. To move
`coverage`, change the pin in the script header and run
`uv lock --script measure-python.py`; the tests check that they run against
the pinned version. Run the tests with:

```sh
uv run --no-project --python '>=3.12' --with coverage==7.14.3 python -I baselines/general/optional/coverage-python/test-measure-python.py
```

`mise run verify` runs them in this repository.
