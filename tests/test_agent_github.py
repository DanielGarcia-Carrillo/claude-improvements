"""Run tools/cloud-setup.sh and tools/agent-github against a scratch HOME.

Nothing touches the network: the token tests stop before any request, or
read a cached token, and the relay tests answer from a fake gh.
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

    def test_writes_the_cloud_rules_once_and_keeps_the_rest(self):
        memory = self.home / ".claude/CLAUDE.md"
        memory.parent.mkdir(parents=True)
        memory.write_text("# Mine\n\nkeep this\n")
        self.run_setup()
        self.run_setup()
        text = memory.read_text()
        self.assertTrue(text.startswith("# Mine\n\nkeep this\n"))
        self.assertEqual(text.count("cloud-setup: begin"), 1)
        self.assertIn((ROOT / "tools/cloud-claude.md").read_text(), text)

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
        relay = self.home / ".local/bin/agent-github-relay"
        self.assertEqual(relay.resolve(), (ROOT / "tools/agent-github/relay").resolve())

    def test_refuses_to_shadow_a_real_skill_directory(self):
        stale = self.home / ".agents/skills/pr-titles"
        stale.mkdir(parents=True)
        (stale / "SKILL.md").write_text("old copy\n")
        result = subprocess.run([str(SETUP)], env=self.env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        self.assertIn("is a directory, not a link", result.stderr)
        self.assertEqual((stale / "SKILL.md").read_text(), "old copy\n")
        self.assertFalse((stale / "pr-titles").exists())
        self.assertIn("cloud-setup: begin", (self.home / ".claude/CLAUDE.md").read_text())
        self.assertTrue((self.home / ".agents/skills/pr-descriptions").is_symlink())

    def test_leaves_unpaired_markers_alone(self):
        memory = self.home / ".claude/CLAUDE.md"
        memory.parent.mkdir(parents=True)
        begin = "<!-- cloud-setup: begin (managed by claude-improvements/tools/cloud-setup.sh) -->"
        for text in (
            f"# Mine\n{begin}\nold rules\n\nkeep this\n",
            f"# Mine\n{begin}\nold rules\n<!-- cloud-setup: end --> \nkeep this\n",
            "# Mine\n<!-- cloud-setup: end -->\nkeep this\n",
        ):
            memory.write_text(text)
            result = subprocess.run([str(SETUP)], env=self.env, capture_output=True, text=True)
            self.assertEqual(result.returncode, 1)
            self.assertIn("don't pair up", result.stderr)
            self.assertEqual(memory.read_text(), text)

    def test_environment_setup_uses_the_checkout_it_starts_in(self):
        env = {**self.env, "GIT_CONFIG_GLOBAL": "/dev/null", "PATH": f"{self.home}/nogit:{os.environ['PATH']}"}
        fake = self.home / "nogit"
        fake.mkdir()
        (fake / "git").write_text("#!/bin/sh\nexit 1\n")
        (fake / "git").chmod(0o755)
        subprocess.run([str(ROOT / "tools/cloud-environment-setup.sh")], cwd=ROOT, env=env, check=True)
        self.assertIn("cloud-setup: begin", (self.home / ".claude/CLAUDE.md").read_text())
        self.assertFalse((self.home / ".agents/claude-improvements").exists())

    def test_second_run_changes_nothing(self):
        self.run_setup()
        before = sorted(str(p) for p in (self.home / ".agents").rglob("*"))
        result = self.run_setup()
        self.assertEqual(sorted(str(p) for p in (self.home / ".agents").rglob("*")), before)
        self.assertIn("3 guides and", result.stdout)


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

    def test_unusable_cache_is_a_miss(self):
        for content in ("{not json", '{"token": "", "expires_epoch": 9999999999}'):
            self.write_cache(3600)
            cache = self.home / ".cache/agent-github/token.json"
            cache.write_text(content)
            # The key is not a real key, so a miss fails at signing, before any request.
            result = subprocess.run([str(TOKEN)], env=self.env, capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0, content)
            self.assertEqual(result.stdout, "", content)
            cache.unlink()
            cache.parent.rmdir()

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



RELAY = ROOT / "tools/agent-github/relay"
CHECK = ROOT / "actions/agent-github/check-request.sh"


class CheckRequestTest(unittest.TestCase):
    def check(self, method, path, body=""):
        env = {**os.environ, "METHOD": method, "API_PATH": path, "BODY": body, "GITHUB_REPOSITORY": "o/r"}
        return subprocess.run([str(CHECK)], env=env, capture_output=True, text=True)

    def test_accepts_this_repository_compare_paths_and_graphql(self):
        for method, path in [
            ("POST", "repos/o/r/pulls"),
            ("GET", "repos/o/r/compare/main...feature"),
            ("GET", "/repos/o/r/pulls?q=a..b"),
            ("POST", "graphql"),
        ]:
            result = self.check(method, path, '{"a": 1}')
            self.assertEqual(result.returncode, 0, (path, result.stdout))

    def test_refuses_other_repositories_traversal_bad_methods_and_bodies(self):
        for method, path, body, message in [
            ("GET", "repos/o/other/pulls", "", "must start with repos/o/r/"),
            ("GET", "repos/o/r/../other/pulls", "", "segments"),
            ("GET", "repos/o/r/./pulls", "", "segments"),
            ("GET", "repos/o/r/pulls/..", "", "segments"),
            ("HEAD", "repos/o/r/pulls", "", "method must be"),
            ("POST", "repos/o/r/pulls", "not json", "not valid JSON"),
        ]:
            result = self.check(method, path, body)
            self.assertEqual(result.returncode, 1, path)
            self.assertIn("::error title=agent-github::", result.stdout)
            self.assertIn(message, result.stdout, path)

# A fake gh that answers the calls relay makes, logs each call, and applies
# --jq with the real jq. FAKE_CONCLUSION and FAKE_DETAILS steer it.
FAKE_GH = r'''#!/bin/bash
set -euo pipefail
printf '%s\n' "$*" >>"$FAKE_LOG"
shift # api
jq_filter=.
args=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --jq) jq_filter=$2; shift 2 ;;
    *) args+=("$1"); shift ;;
  esac
done
set -- "${args[@]}"
if [[ $1 == -X ]]; then shift 2; fi
path=$1
case "$path" in
  repos/o/r) out='{"default_branch":"main"}' ;;
  repos/o/r/actions/workflows/agent-github.yml/dispatches)
    if [[ ${FAKE_DETAILS:-1} == 1 ]]; then out='{"workflow_run_id":7}'; else out=''; fi ;;
  repos/o/r/actions/workflows/agent-github.yml/runs*)
    id=$(grep -o 'inputs\[request_id\]=[^ ]*' "$FAKE_LOG" | head -n 1 | cut -d= -f2)
    out="{\"workflow_runs\":[{\"id\":5,\"name\":\"agent-github\",\"display_title\":\"agent-github other\"},{\"id\":7,\"name\":\"agent-github\",\"display_title\":\"agent-github $id\"}]}" ;;
  repos/o/r/actions/runs/7)
    out="{\"status\":\"completed\",\"conclusion\":\"${FAKE_CONCLUSION:-success}\",\"html_url\":\"https://run/7\"}" ;;
  repos/o/r/actions/runs/7/jobs) out='{"jobs":[{"id":9}]}' ;;
  repos/o/r/check-runs/9/annotations)
    if [[ ${FAKE_CONCLUSION:-success} == success ]]; then
      out='[{"title":"agent-github response","message":"HTTP 201 {\"number\":12,\"html_url\":\"https://pr/12\"}"}]'
    else
      out='[{"title":"agent-github response","message":"HTTP 422 {\"message\":\"Validation Failed\"}"}]'
    fi ;;
  *) echo "fake gh: unexpected $path" >&2; exit 1 ;;
esac
[[ -z $out ]] && exit 0
jq -r "$jq_filter" <<<"$out"
'''


class RelayTest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        gh = self.dir / "gh"
        gh.write_text(FAKE_GH)
        gh.chmod(0o755)
        self.log = self.dir / "log"
        self.log.write_text("")
        self.env = {
            **os.environ,
            "PATH": f"{self.dir}:{os.environ['PATH']}",
            "FAKE_LOG": str(self.log),
            "AGENT_GITHUB_POLL": "0",
            "AGENT_GITHUB_TIMEOUT": "5",
            "AGENT_GITHUB_OWNER": "o",
        }

    def relay(self, *args, stdin=None, **env):
        return subprocess.run(
            [str(RELAY), *args], input=stdin, env={**self.env, **env}, capture_output=True, text=True
        )

    def test_dispatches_and_prints_the_response(self):
        result = self.relay("o/r", "POST", "repos/o/r/pulls", "-", stdin='{"title": "t", "head": "b"}')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, '{"number":12,"html_url":"https://pr/12"}\n')
        dispatch = [line for line in self.log.read_text().splitlines() if "dispatches" in line][0]
        self.assertIn("ref=main", dispatch)
        self.assertIn('inputs[body]={"title":"t","head":"b"}', dispatch)
        self.assertIn("inputs[path]=repos/o/r/pulls", dispatch)

    def test_finds_the_run_by_name_without_run_details(self):
        result = self.relay("o/r", "GET", "repos/o/r/pulls/1", FAKE_DETAILS="0")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('"number":12', result.stdout)

    def test_failed_call_exits_1_with_github_message(self):
        result = self.relay("o/r", "GET", "repos/o/r/pulls/1", FAKE_CONCLUSION="failure")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Validation Failed", result.stderr)
        self.assertIn("https://run/7", result.stderr)

    def test_refuses_another_repository_before_dispatching(self):
        result = self.relay("o/r", "GET", "repos/o/other/pulls")
        self.assertEqual(result.returncode, 2)
        self.assertIn("must start with repos/o/r/", result.stderr)
        self.assertEqual(self.log.read_text(), "")

    def test_refuses_a_repository_of_another_owner_before_dispatching(self):
        result = self.relay("upstream/r", "POST", "repos/upstream/r/pulls", "-", stdin="{}")
        self.assertEqual(result.returncode, 2)
        self.assertIn("isn't owned by o; write there as o with plain gh", result.stderr)
        self.assertEqual(self.log.read_text(), "")

    def test_owner_matches_regardless_of_case(self):
        result = self.relay("O/r", "GET", "repos/O/r/pulls/1", AGENT_GITHUB_OWNER="o")
        self.assertNotIn("isn't owned by", result.stderr)

    def test_defaults_to_daniels_account(self):
        env = {k: v for k, v in self.env.items() if k != "AGENT_GITHUB_OWNER"}
        result = subprocess.run(
            [str(RELAY), "o/r", "GET", "repos/o/r/pulls/1"], env=env, capture_output=True, text=True
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("isn't owned by DanielGarcia-Carrillo", result.stderr)
        self.assertEqual(self.log.read_text(), "")

    def test_refuses_a_body_that_is_not_json(self):
        result = self.relay("o/r", "POST", "repos/o/r/issues/1/comments", "-", stdin="not json")
        self.assertEqual(result.returncode, 2)
        self.assertIn("not valid JSON", result.stderr)


if __name__ == "__main__":
    unittest.main()
