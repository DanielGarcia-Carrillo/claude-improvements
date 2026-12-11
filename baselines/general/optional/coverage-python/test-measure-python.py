"""Regression tests for measure-python.py; see README.md for how to run them."""

import contextlib
import io
import json
import re
import os
from pathlib import Path, PureWindowsPath
import runpy
import tempfile
import unittest
from unittest import mock

collector = runpy.run_path(str(Path(__file__).with_name("measure-python.py")))


def write(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


class Checkout:
    """A temporary root with a scripts/ folder, removed on exit."""

    def __enter__(self) -> Path:
        self.directory = tempfile.TemporaryDirectory()
        return Path(self.directory.name).resolve()

    def __exit__(self, *exc: object) -> None:
        self.directory.cleanup()


def run_main(*argv: str) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        status = collector["main"](list(argv))
    return status, out.getvalue(), err.getvalue()


class MeasurementTest(unittest.TestCase):
    def test_runs_against_the_pinned_coverage(self):
        import coverage

        header = Path(__file__).with_name("measure-python.py").read_text(encoding="utf-8")
        pinned = re.search(r'"coverage==([^"]+)"', header)[1]
        self.assertEqual(coverage.__version__, pinned, "run these tests with the coverage the collector pins")

    def test_subprocesses_count_only_for_the_actual_checkout_path(self):
        with Checkout() as root:
            output = root / "output"
            output.mkdir()
            for source in ("scripts/worker.py", "fixture/scripts/unused.py", "scripts/unused.py"):
                write(root / source, "print('called')\n")
            write(
                root / "scripts/test-worker.py",
                "import subprocess, sys\n"
                "subprocess.run([sys.executable, 'scripts/worker.py'], check=True)\n"
                "subprocess.run(['python3', 'scripts/unused.py'], cwd='fixture', check=True)\n",
            )
            sources, tests = collector["select"](root, ["scripts/*.py"], ["scripts/test-*.py"], [], [])
            rows = collector["measure"](root, output, sources, tests)
            self.assertEqual(rows, [("scripts/unused.py", 0, 1), ("scripts/worker.py", 1, 1)])
            files = json.loads((output / "python.json").read_text())["files"]
            self.assertEqual(files["scripts/worker.py"]["executed_lines"], [1])
            self.assertEqual(files["scripts/unused.py"]["missing_lines"], [1])

    def test_missing_report_is_an_error(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(FileNotFoundError):
                collector["read_report"](Path(directory) / "missing.json", {"scripts/worker.py"})

    def test_wrong_file_with_same_basename_is_an_error(self):
        with tempfile.TemporaryDirectory() as directory:
            report = write(Path(directory) / "python.json", '{"files": {"fixture/scripts/worker.py": {}}}')
            with self.assertRaisesRegex(ValueError, "missing=.*scripts/worker.py.*unexpected=.*fixture/scripts/worker.py"):
                collector["read_report"](report, {"scripts/worker.py"})

    def test_zero_executed_statements_is_an_error(self):
        with tempfile.TemporaryDirectory() as directory:
            summary = {"summary": {"covered_lines": 0, "num_statements": 3}}
            report = write(Path(directory) / "python.json", json.dumps({"files": {"scripts/a.py": summary}}))
            with self.assertRaisesRegex(ValueError, "No executed statements"):
                collector["read_report"](report, {"scripts/a.py"})


class SelectionTest(unittest.TestCase):
    def test_excluded_test_stays_a_source_and_tests_are_never_sources(self):
        with Checkout() as root:
            for name in ("tool.py", "test-tool.py", "test-budget.py"):
                write(root / "scripts" / name, "")
            sources, tests = collector["select"](
                root, ["scripts/*.py"], ["scripts/test-*.py"], [], ["scripts/test-budget.py"]
            )
            self.assertEqual([p.name for p in sources], ["test-budget.py", "tool.py"])
            self.assertEqual([p.name for p in tests], ["test-tool.py"])

    def test_excluded_sources_and_symlinks_are_dropped(self):
        with Checkout() as root:
            write(root / "scripts/tool.py", "")
            write(root / "scripts/generated.py", "")
            write(root / "scripts/test-tool.py", "")
            (root / "scripts/link.py").symlink_to(root / "scripts/tool.py")
            sources, _ = collector["select"](
                root, ["scripts/*.py"], ["scripts/test-*.py"], ["scripts/generated.py"], []
            )
            self.assertEqual([p.name for p in sources], ["tool.py"])

    def test_equivalent_spellings_and_symlinked_folders_name_one_real_file(self):
        with Checkout() as root:
            write(root / "scripts/tool.py", "")
            write(root / "scripts/test-tool.py", "")
            (root / "alias").symlink_to(root / "scripts")
            sources, tests = collector["select"](
                root, ["scripts/../scripts/*.py", "alias/tool.py"], ["scripts/test-*.py"], [], []
            )
            self.assertEqual([p.relative_to(root).as_posix() for p in sources], ["scripts/tool.py"])
            self.assertEqual([p.name for p in tests], ["test-tool.py"])

    def test_report_keys_with_windows_separators_match(self):
        with tempfile.TemporaryDirectory() as directory:
            summary = {"summary": {"covered_lines": 1, "num_statements": 1}}
            report = write(Path(directory) / "python.json", json.dumps({"files": {"scripts\\a.py": summary}}))
            # Coverage on Windows separates report keys with backslashes.
            with mock.patch.dict(collector["read_report"].__globals__, {"PurePath": PureWindowsPath}):
                self.assertEqual(collector["read_report"](report, {"scripts/a.py"}), [("scripts/a.py", 1, 1)])

    def test_repeated_and_recursive_globs(self):
        with Checkout() as root:
            write(root / "tools/a.py", "")
            write(root / "ops/deep/b.py", "")
            write(root / "tests/test_a.py", "")
            sources, tests = collector["select"](root, ["tools/*.py", "ops/**/*.py"], ["tests/test_*.py"], [], [])
            self.assertEqual([p.relative_to(root).as_posix() for p in sources], ["ops/deep/b.py", "tools/a.py"])
            self.assertEqual([p.name for p in tests], ["test_a.py"])

    def test_empty_sets_and_absolute_patterns_are_errors(self):
        with Checkout() as root:
            write(root / "scripts/tool.py", "")
            with self.assertRaisesRegex(ValueError, "No test scripts"):
                collector["select"](root, ["scripts/*.py"], ["scripts/test-*.py"], [], [])
            write(root / "scripts/test-tool.py", "")
            with self.assertRaisesRegex(ValueError, "No source scripts"):
                collector["select"](root, ["scripts/*.py"], ["scripts/test-*.py"], ["scripts/tool.py"], [])
            with self.assertRaisesRegex(ValueError, "relative to the root"):
                collector["select"](root, [str(root / "scripts/*.py")], ["scripts/test-*.py"], [], [])

    def test_patterns_cannot_reach_outside_the_root(self):
        with Checkout() as parent:
            write(parent / "outside.py", "")
            root = parent / "checkout"
            write(root / "scripts/test-tool.py", "")
            with self.assertRaisesRegex(ValueError, "outside"):
                collector["select"](root, ["../*.py"], ["scripts/test-*.py"], [], [])


class CommandTest(unittest.TestCase):
    def test_defaults_report_least_covered_and_step_summary(self):
        with Checkout() as root:
            write(root / "scripts/full.py", "x = 1\n")
            write(root / "scripts/half.py", "if __name__ == '__main__':\n    print('ran')\n")
            write(root / "scripts/empty.py", "")
            write(
                root / "scripts/test-all.py",
                "import runpy\n"
                "runpy.run_path('scripts/full.py')\n"
                "runpy.run_path('scripts/half.py')\n",
            )
            summary = root / "summary.md"
            with mock.patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(summary)}):
                status, out, err = run_main("--root", str(root), "--label", "Ops", "--top", "1")
            self.assertEqual((status, err), (0, ""))
            self.assertIn("Ops line coverage: 2/3 (66.7%)", out)
            self.assertIn("50.0%  1/2  scripts/half.py", out)
            self.assertNotIn("scripts/full.py", out)
            reports = list((root / ".cache/coverage").glob("python-*/python.json"))
            self.assertEqual(len(reports), 1)
            text = summary.read_text()
            self.assertIn("### Ops line coverage: 2/3 (66.7%)", text)
            self.assertIn("| `scripts/half.py` | 1 | 2 | 50.0% |", text)

    def test_failing_test_script_fails_the_command(self):
        with Checkout() as root:
            write(root / "src/tool.py", "x = 1\n")
            write(root / "checks/test-tool.py", "raise SystemExit(3)\n")
            status, _, err = run_main(
                "--root", str(root), "--sources", "src/*.py", "--tests", "checks/test-*.py", "--output-base", "out"
            )
            self.assertEqual(status, 1)
            self.assertIn("Python coverage failed", err)
            self.assertTrue((root / "out").is_dir())

    def test_no_matching_tests_fails_before_writing_reports(self):
        with Checkout() as root:
            write(root / "scripts/tool.py", "")
            status, _, err = run_main("--root", str(root))
            self.assertEqual(status, 1)
            self.assertIn("No test scripts match", err)
            self.assertFalse((root / ".cache").exists())


if __name__ == "__main__":
    unittest.main()
