"""Run the upstream-pr skill's scan.sh against scratch Git repositories."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCAN = ROOT / "mods/upstream-pr/skills/upstream-pr/scripts/scan.sh"
TOKEN = "ghp_" + "abcdefghijklmnopqrstuvwxyz0123456789"


class ScanTest(unittest.TestCase):
    def setUp(self):
        self.repo = Path(tempfile.mkdtemp())
        self.env = {
            **os.environ,
            "GIT_AUTHOR_NAME": "A",
            "GIT_AUTHOR_EMAIL": "a@example.com",
            "GIT_COMMITTER_NAME": "A",
            "GIT_COMMITTER_EMAIL": "a@example.com",
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CONFIG_NOSYSTEM": "1",
        }
        self.git("init", "-q", "-b", "main")
        (self.repo / "README").write_text("base\n")
        self.commit("base")
        self.git("checkout", "-q", "-b", "branch")

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.repo, env=self.env, check=True, capture_output=True)

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def scan(self, *args):
        return subprocess.run(
            ["bash", str(SCAN), *args], cwd=self.repo, env=self.env, capture_output=True, text=True
        )

    def test_clean_branch_passes(self):
        (self.repo / "fix.txt").write_text("a fix\n")
        self.commit("fix")
        result = self.scan("main")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Scan clean", result.stdout)

    def test_finds_a_token_a_later_commit_removed(self):
        (self.repo / "secret.txt").write_text(f"token {TOKEN}\n")
        self.commit("add")
        (self.repo / "secret.txt").unlink()
        self.commit("remove")
        result = self.scan("main")
        self.assertEqual(result.returncode, 1)
        self.assertIn("token\tsecret.txt:1@", result.stdout)
        self.assertNotIn(TOKEN, result.stdout)

    def test_location_match_never_prints_the_line(self):
        (self.repo / "fix.txt").write_text("a fix\n")
        self.commit("fix")
        extra = Path(tempfile.mkdtemp()) / "home" / "someperson"
        extra.mkdir(parents=True)
        description = extra / "description.md"
        description.write_text(f"{TOKEN} pasted\n")
        result = self.scan("main", str(description))
        self.assertEqual(result.returncode, 1)
        self.assertNotIn(TOKEN, result.stdout)
        self.assertNotIn("home-path", result.stdout)

    def test_deny_matches_an_empty_file_name(self):
        (self.repo / "private-project.txt").write_text("")
        self.commit("empty")
        result = self.scan("--deny", "private-project", "main")
        self.assertEqual(result.returncode, 1)
        self.assertIn("deny\tname\tprivate-project", result.stdout)

    def merge_with(self, name, text):
        self.git("checkout", "-q", "-b", "side")
        (self.repo / "side.txt").write_text("side\n")
        self.commit("side")
        self.git("checkout", "-q", "branch")
        (self.repo / "topic.txt").write_text("topic\n")
        self.commit("topic")
        self.git("merge", "-q", "--no-commit", "--no-ff", "side")
        (self.repo / name).write_text(text)
        self.git("add", name)
        self.git("commit", "-q", "-m", "merge")

    def test_finds_a_name_only_a_merge_adds(self):
        self.merge_with("private-project.txt", "")
        result = self.scan("--deny", "private-project", "main")
        self.assertEqual(result.returncode, 1)
        self.assertIn("deny\tname\tprivate-project", result.stdout)

    def test_finds_a_token_only_a_merge_adds(self):
        self.merge_with("merged.txt", f"one\n{TOKEN}\n")
        result = self.scan("main")
        self.assertEqual(result.returncode, 1)
        self.assertIn("token\tmerged.txt:2@", result.stdout)

    def test_finds_a_large_file_a_later_commit_removed(self):
        (self.repo / "dump.bin").write_bytes(os.urandom(1100 * 1024))
        self.commit("add dump")
        (self.repo / "dump.bin").unlink()
        self.commit("remove dump")
        result = self.scan("main")
        self.assertEqual(result.returncode, 1)
        self.assertIn("file\tdump.bin\tlarge file", result.stdout)

    def test_names_with_tabs_and_submodules_do_not_stop_the_scan(self):
        (self.repo / "tab\tname.txt").write_text("x\n")
        self.git("add", "-A")
        # A submodule whose commit this repository does not hold.
        self.git("update-index", "--add", "--cacheinfo", f"160000,{'1' * 40},vendor/lib")
        self.git("commit", "-q", "-m", "odd entries")
        result = self.scan("main")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("2 changed files", result.stdout)


if __name__ == "__main__":
    unittest.main()
