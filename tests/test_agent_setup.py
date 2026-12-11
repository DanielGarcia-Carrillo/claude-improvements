"""Run tools/cloud-setup.sh and tools/agent-github against a scratch HOME.

Nothing touches the network: the token tests stop before any request, or
read a cached token.
"""

import json
import os
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SETUP = ROOT / "tools/cloud-setup.sh"
TOKEN = ROOT / "tools/agent-github/gh-app-token"
HELPER = ROOT / "tools/agent-github/git-credential-agent"


class CloudSetupTest(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp())
        self.env = {**os.environ, "HOME": str(self.home)}

    def run_setup(self):
        return subprocess.run([str(SETUP)], env=self.env, capture_output=True, text=True, check=True)

    def test_installs_guides_and_links_every_mod_skill(self):
        self.run_setup()
        guides = self.home / ".agents/guides"
        self.assertEqual(
            (guides / "pull-requests.md").read_text(), (ROOT / "baselines/pr-workflow.md").read_text()
        )
        for name in ("issue-completion.md", "issue-triage.md"):
            self.assertEqual((guides / name).read_text(), (ROOT / "baselines" / name).read_text())
        skills = sorted(p.name for p in (ROOT / "mods").glob("*/skills/*") if p.is_dir())
        linked = self.home / ".agents/skills"
        self.assertEqual(sorted(p.name for p in linked.iterdir()), skills)
        for name in skills:
            self.assertTrue((linked / name / "SKILL.md").is_file(), name)

    def test_second_run_changes_nothing(self):
        self.run_setup()
        before = sorted(str(p) for p in (self.home / ".agents").rglob("*"))
        result = self.run_setup()
        self.assertEqual(sorted(str(p) for p in (self.home / ".agents").rglob("*")), before)
        self.assertIn("installed 3 guides", result.stdout)


class AgentTokenTest(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp())
        self.env = {**os.environ, "HOME": str(self.home)}
        self.env.pop("AGENT_GITHUB_KEY", None)

    def test_missing_key_says_where_it_looked(self):
        result = subprocess.run([str(TOKEN)], env=self.env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        self.assertIn("no private key at", result.stderr)
        self.assertIn("AGENT_GITHUB_KEY", result.stderr)
        self.assertEqual(result.stdout, "")

    def write_cache(self, expires_in):
        key = self.home / "key.pem"
        key.write_text("not read while the cache is fresh\n")
        self.env["AGENT_GITHUB_KEY"] = str(key)
        cache = self.home / ".cache/agent-github/token.json"
        cache.parent.mkdir(parents=True)
        cache.write_text(json.dumps({"token": "cached-token", "expires_epoch": int(time.time()) + expires_in}))

    def test_fresh_cached_token_is_reused(self):
        self.write_cache(3600)
        result = subprocess.run([str(TOKEN)], env=self.env, capture_output=True, text=True, check=True)
        self.assertEqual(result.stdout, "cached-token\n")

    def test_credential_helper_answers_only_for_github(self):
        self.write_cache(3600)
        github = subprocess.run(
            [str(HELPER), "get"], input="protocol=https\nhost=github.com\n\n",
            env=self.env, capture_output=True, text=True, check=True,
        )
        self.assertEqual(github.stdout, "username=x-access-token\npassword=cached-token\n")
        other = subprocess.run(
            [str(HELPER), "get"], input="protocol=https\nhost=example.com\n\n",
            env=self.env, capture_output=True, text=True, check=True,
        )
        self.assertEqual(other.stdout, "")
        store = subprocess.run([str(HELPER), "store"], input="", env=self.env, capture_output=True, text=True)
        self.assertEqual((store.returncode, store.stdout), (0, ""))


if __name__ == "__main__":
    unittest.main()
