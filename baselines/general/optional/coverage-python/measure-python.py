# /// script
# requires-python = ">=3.12"
# dependencies = ["coverage==7.14.3"]
# ///
"""Measure line coverage of a directory of Python scripts run by test scripts.

Each test script runs under coverage with subprocess tracing, so scripts the
tests start as child processes count too. Every source file is reported,
including ones no test imports or runs, and the report's paths must match
the source inventory exactly. Vendor this file and its lock; see README.md.
"""

import argparse
import contextlib
import json
import os
from pathlib import Path, PurePath
import subprocess
import sys
import tempfile

from coverage import Coverage, CoverageException

DEFAULT_SOURCES = ["scripts/*.py"]
DEFAULT_TESTS = ["scripts/test-*.py"]
DEFAULT_OUTPUT_BASE = ".cache/coverage"


def expand(root: Path, patterns: list[str]) -> set[Path]:
    """Resolve root-relative glob patterns to regular files inside root.

    Matches are stored by their real path, which is how coverage names them,
    so `a/../a/x.py` and a file reached through a symlinked directory compare
    equal to the plain spelling. Symlinked files themselves are skipped.
    """
    files: set[Path] = set()
    for pattern in patterns:
        if Path(pattern).is_absolute():
            raise ValueError(f"Pattern must be relative to the root: {pattern}")
        for match in root.glob(pattern):
            if match.is_symlink() or not match.is_file():
                continue
            real = match.resolve()
            if not real.is_relative_to(root):
                raise ValueError(f"Pattern {pattern} matched {match}, outside {root}")
            files.add(real)
    return files


def select(
    root: Path,
    sources: list[str],
    tests: list[str],
    exclude_sources: list[str],
    exclude_tests: list[str],
) -> tuple[list[Path], list[Path]]:
    """Pick the test scripts and the sources they are measured against.

    A file excluded from the tests but matched by the sources is a source,
    such as a test-runner helper named like a test. Tests are never sources.
    """
    test_files = expand(root, tests) - expand(root, exclude_tests)
    source_files = expand(root, sources) - test_files - expand(root, exclude_sources)
    if not test_files:
        raise ValueError(f"No test scripts match {tests} under {root}")
    if not source_files:
        raise ValueError(f"No source scripts match {sources} under {root}")
    return sorted(source_files), sorted(test_files)


def read_report(report: Path, expected: set[str]) -> list[tuple[str, int, int]]:
    """Require each source under its root-relative path, including zero-hit files.

    Returns (path, covered lines, statements) for every file.
    """
    # Coverage keys files with the platform's separator; compare in POSIX form.
    files = {PurePath(path).as_posix(): file for path, file in json.loads(report.read_text(encoding="utf-8"))["files"].items()}
    missing = sorted(expected - files.keys())
    unexpected = sorted(files.keys() - expected)
    if missing or unexpected:
        raise ValueError(f"Coverage paths differ from source inventory: missing={missing}, unexpected={unexpected}")
    rows = sorted(
        (path, file["summary"]["covered_lines"], file["summary"]["num_statements"]) for path, file in files.items()
    )
    if not sum(row[1] for row in rows) or not sum(row[2] for row in rows):
        raise ValueError("No executed statements in the measured sources")
    return rows


def measure(root: Path, output: Path, sources: list[Path], tests: list[Path]) -> list[tuple[str, int, int]]:
    """Run each test under coverage from root and report on the sources."""
    # Leave the default absolute paths in the raw traces: a script run from a
    # fixture copy under another directory cannot then credit the real script
    # through a common relative path.
    config = output / "coveragerc"
    config.write_text("[run]\npatch = subprocess\n", encoding="utf-8")
    data_file = output / ".coverage"
    env = {
        **os.environ,
        "COVERAGE_RCFILE": str(config),
        "COVERAGE_FILE": str(data_file),
        # Child processes that call `python3` get the interpreter that has coverage.
        "PATH": str(Path(sys.executable).parent) + os.pathsep + os.environ.get("PATH", ""),
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    for test in tests:
        subprocess.run([sys.executable, "-m", "coverage", "run", str(test)], cwd=root, env=env, check=True)

    report = output / "python.json"
    with contextlib.chdir(root):
        coverage = Coverage(config_file=str(config), data_file=str(data_file))
        coverage.combine(strict=True)
        # Explicit report inputs keep sources that were never imported or run.
        coverage.json_report(morfs=[str(file) for file in sources], outfile=str(report))
    return read_report(report, {file.relative_to(root).as_posix() for file in sources})


def percent(covered: int, total: int) -> str:
    return f"{covered / total:.1%}" if total else "n/a"


def least_covered(rows: list[tuple[str, int, int]], count: int) -> list[tuple[str, int, int]]:
    """Files with statements, lowest coverage first, then most missed lines."""
    measured = [row for row in rows if row[2]]
    return sorted(measured, key=lambda row: (row[1] / row[2], row[1] - row[2], row[0]))[:count]


def step_summary(rows: list[tuple[str, int, int]], label: str, count: int) -> str:
    covered = sum(row[1] for row in rows)
    total = sum(row[2] for row in rows)
    lines = [
        f"### {label} line coverage: {covered}/{total} ({percent(covered, total)})",
        "",
        "| File | Covered | Statements | Coverage |",
        "|---|---:|---:|---:|",
    ]
    lines += [f"| `{path}` | {hit} | {all_} | {percent(hit, all_)} |" for path, hit, all_ in least_covered(rows, count)]
    return "\n".join(lines) + "\n"


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=Path.cwd(), help="checkout to measure (default: the current directory)")
    parser.add_argument(
        "--sources",
        action="append",
        metavar="GLOB",
        help=f"root-relative glob of measured scripts; repeatable (default: {' '.join(DEFAULT_SOURCES)})",
    )
    parser.add_argument(
        "--tests",
        action="append",
        metavar="GLOB",
        help=f"root-relative glob of test scripts to run; repeatable (default: {' '.join(DEFAULT_TESTS)})",
    )
    parser.add_argument("--exclude-sources", action="append", default=[], metavar="GLOB", help="drop matches from the measured scripts")
    parser.add_argument(
        "--exclude-tests",
        action="append",
        default=[],
        metavar="GLOB",
        help="do not run these as tests; they stay measured if --sources matches them",
    )
    parser.add_argument(
        "--output-base",
        type=Path,
        default=Path(DEFAULT_OUTPUT_BASE),
        help=f"folder, relative to the root, for each run's python-* report folder (default: {DEFAULT_OUTPUT_BASE})",
    )
    parser.add_argument("--top", type=int, default=10, metavar="N", help="least-covered files to list (default: 10)")
    parser.add_argument("--label", default="Python", help="name in the printed totals and step summary")
    args = parser.parse_args(argv)
    args.sources = args.sources or DEFAULT_SOURCES
    args.tests = args.tests or DEFAULT_TESTS
    if args.top < 0:
        parser.error("--top must be zero or more")
    return args


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    root = args.root.resolve()
    try:
        sources, tests = select(root, args.sources, args.tests, args.exclude_sources, args.exclude_tests)
        base = root / args.output_base
        base.mkdir(parents=True, exist_ok=True)
        output = Path(tempfile.mkdtemp(prefix="python-", dir=base))
        print(f"Coverage reports: {output}", flush=True)
        rows = measure(root, output, sources, tests)
    except (CoverageException, OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        print(f"{args.label} coverage failed: {error}", file=sys.stderr)
        return 1
    covered = sum(row[1] for row in rows)
    total = sum(row[2] for row in rows)
    print(f"{args.label} line coverage: {covered}/{total} ({percent(covered, total)})")
    worst = least_covered(rows, args.top)
    if worst:
        print("Least covered:")
        for path, hit, all_ in worst:
            print(f"  {percent(hit, all_):>6}  {hit}/{all_}  {path}")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as file:
            file.write(step_summary(rows, args.label, args.top))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
