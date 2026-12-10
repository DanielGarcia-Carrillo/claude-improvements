"""Run mods/pr-images against a fake gh, ffmpeg and ffprobe.

The fake gh keeps the Git Data API's objects and refs in a JSON file, so
the tests can read back what the script stored. Nothing touches the
network. tests/live-access.sh in the mod checks the real GitHub behavior.
"""

import base64
import hashlib
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

SCRIPT = (
    Path(__file__).resolve().parents[1] / "mods/pr-images/skills/pr-images/pr-images"
)
REPO = "owner/repo"
REF = "agent-assets/main"

FAKE_GH = r'''
import base64, hashlib, json, os, sys

state_path = os.environ["FAKE_STATE"]
with open(state_path) as f:
    state = json.load(f)
state["calls"].append(sys.argv[1:])


def save():
    with open(state_path, "w") as f:
        json.dump(state, f)


def fail(message):
    save()
    print(message, file=sys.stderr)
    sys.exit(1)


def reply(obj, jq):
    save()
    if jq:
        for key in jq.strip(".").split("."):
            obj = obj[key]
    print(obj if isinstance(obj, str) else json.dumps(obj))
    sys.exit(0)


def new_id(kind, payload):
    return hashlib.sha1((kind + json.dumps(payload, sort_keys=True)).encode()).hexdigest()


args = sys.argv[1:]
if args[:2] == ["repo", "view"]:
    reply({"nameWithOwner": state["repo"]}, ".nameWithOwner")
assert args[0] == "api", args
args = args[1:]
method, path, fields, jq, use_stdin = "GET", None, {}, None, False
while args:
    a = args.pop(0)
    if a == "-X":
        method = args.pop(0)
    elif a in ("-f", "-F"):
        key, _, value = args.pop(0).partition("=")
        fields[key] = value
    elif a == "--jq":
        jq = args.pop(0)
    elif a == "--input":
        args.pop(0)
        use_stdin = True
    else:
        path = a
body = json.load(sys.stdin) if use_stdin else fields
if (fields or use_stdin) and method == "GET":
    method = "POST"

prefix = "repos/" + state["repo"]
if path == prefix:
    reply({"visibility": state["visibility"]}, jq)
rest = path[len(prefix) + 1 :]

if rest == "git/blobs":
    content = base64.b64decode(body["content"]).decode("latin-1")
    sha = hashlib.sha1(content.encode("latin-1")).hexdigest()
    state["blobs"][sha] = content
    reply({"sha": sha}, jq)
if rest == "git/trees":
    files = dict(state["trees"][body["base_tree"]]) if "base_tree" in body else {}
    for entry in body["tree"]:
        if entry["path"] in files:
            fail("duplicate path " + entry["path"])
        files[entry["path"]] = entry["sha"]
    sha = new_id("tree", files)
    state["trees"][sha] = files
    reply({"sha": sha}, jq)
if rest == "git/commits" and method == "POST":
    commit = {"tree": body["tree"], "parents": body.get("parents", []), "message": body["message"]}
    sha = new_id("commit", [commit, len(state["commits"])])
    state["commits"][sha] = commit
    reply({"sha": sha}, jq)
if rest.startswith("git/commits/"):
    commit = state["commits"][rest.split("/")[-1]]
    reply({"tree": {"sha": commit["tree"]}}, jq)
if rest == "git/ref/" + "agent-assets/main":
    if "agent-assets/main" not in state["refs"]:
        fail("Not Found (HTTP 404)")
    reply({"object": {"sha": state["refs"]["agent-assets/main"]}}, jq)
if rest == "git/refs" and method == "POST":
    name = body["ref"].removeprefix("refs/")
    if name in state["refs"]:
        fail("Reference already exists (HTTP 422)")
    state["refs"][name] = body["sha"]
    reply({"ref": body["ref"]}, jq)
if rest.startswith("git/refs/") and method == "PATCH":
    if state["patch_failures"] > 0:
        state["patch_failures"] -= 1
        fail("Update is not a fast forward (HTTP 422)")
    name = rest.removeprefix("git/refs/")
    assert body["force"] == "false", body
    old = state["refs"][name]
    if old not in state["commits"][body["sha"]]["parents"]:
        fail("Update is not a fast forward (HTTP 422)")
    state["refs"][name] = body["sha"]
    reply({"ref": "refs/" + name}, jq)
fail("unexpected call " + method + " " + path)
'''

# Writes a file that names its input, so each output is unique.
FAKE_FFMPEG = r'''
import os, sys
with open(os.environ["FAKE_STATE"] + ".ffmpeg", "a") as log:
    log.write(" ".join(sys.argv[1:]) + "\n")
source = sys.argv[sys.argv.index("-i") + 1]
with open(sys.argv[-1], "w") as out:
    out.write("converted " + source + " " + " ".join(sys.argv[1:-1]))
'''

FAKE_FFPROBE = r'''
import os
print(os.environ.get("FAKE_WIDTH", "800"))
'''


class PrImagesTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.bin = self.root / "bin"
        self.bin.mkdir()
        for name, source in (("gh", FAKE_GH), ("ffmpeg", FAKE_FFMPEG), ("ffprobe", FAKE_FFPROBE)):
            tool = self.bin / name
            tool.write_text(f"#!{sys.executable}\n" + textwrap.dedent(source))
            tool.chmod(tool.stat().st_mode | stat.S_IXUSR)
        self.state_path = self.root / "state.json"
        self.write_state(visibility="private")

    def write_state(self, **changes):
        state = {
            "repo": REPO,
            "visibility": "private",
            "blobs": {},
            "trees": {},
            "commits": {},
            "refs": {},
            "calls": [],
            "patch_failures": 0,
        }
        if self.state_path.exists():
            state.update(json.loads(self.state_path.read_text()))
        state.update(changes)
        self.state_path.write_text(json.dumps(state))

    def state(self):
        return json.loads(self.state_path.read_text())

    def file(self, name, content=b"image"):
        path = self.root / "in" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        return str(path)

    def run_script(self, *args, agent=True, width=None):
        env = {
            "PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}",
            "FAKE_STATE": str(self.state_path),
            "HOME": str(self.root),
        }
        if agent:
            env["AGENT_GITHUB_APP"] = "dgc-agent"
        if width is not None:
            env["FAKE_WIDTH"] = str(width)
        return subprocess.run(
            [str(SCRIPT), *args], env=env, capture_output=True, text=True
        )

    def ok(self, *args, **kwargs):
        result = self.run_script(*args, **kwargs)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def refused(self, *args, message, **kwargs):
        result = self.run_script(*args, **kwargs)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(message, result.stderr)
        self.assertEqual(self.state()["refs"], {}, "nothing may be stored")

    def stored(self):
        """The files under the ref's tip, as {path: content}."""
        state = self.state()
        tree = state["trees"][state["commits"][state["refs"][REF]]["tree"]]
        return {path: state["blobs"][sha] for path, sha in tree.items()}

    def links(self, output):
        """Each Markdown link target, as the stored path it points at."""
        commit = self.state()["refs"][REF]
        prefix = f"https://github.com/{REPO}/blob/{commit}/"
        targets = re.findall(r"\]\(([^)]*)\)", output)
        for target in targets:
            self.assertTrue(target.startswith(prefix), target)
            self.assertTrue(target.endswith("?raw=true"), target)
        return [t[len(prefix) : -len("?raw=true")] for t in targets]

    # Refusals: each must leave the repository untouched.

    def test_refuses_without_the_agent_environment(self):
        self.refused(self.file("a.png"), agent=False, message="AGENT_GITHUB_APP is not set")

    def test_refuses_a_public_repository_without_public(self):
        self.write_state(visibility="public")
        self.refused(self.file("a.png"), message="is public")

    def test_refuses_unsupported_files_and_bad_options(self):
        self.refused(self.file("notes.txt"), message="not a PNG")
        self.refused(self.root / "missing.png", message="not a file")
        self.refused("--pr", "abc", self.file("a.png"), message="--pr takes a number")
        self.refused("--max-width", "0", self.file("a.png"), message="--max-width takes")
        self.refused("--bogus", self.file("a.png"), message="unknown option")
        self.refused(message="no files given")

    def test_refuses_an_image_over_10_mb(self):
        big = self.file("big.png", b"x" * (10 * 1024 * 1024 + 1))
        self.refused(big, message="larger than 10 MB")

    # Uploads.

    def test_first_upload_creates_the_ref_and_links_by_commit(self):
        result = self.ok("--pr", "7", "--alt", "Settings page", self.file("shot.png", b"one"))
        self.assertRegex(result.stdout, r"^!\[Settings page\]\(")
        [path] = self.links(result.stdout)
        self.assertRegex(path, r"^pr-7/\d{4}-\d{2}-\d{2}/[0-9a-f]{8}-1-shot\.png$")
        self.assertEqual(self.stored(), {path: "one"})
        commit = self.state()["commits"][self.state()["refs"][REF]]
        self.assertEqual(commit["parents"], [])

    def test_later_uploads_extend_the_ref_and_keep_old_files(self):
        first = self.links(self.ok(self.file("a.png", b"first")).stdout)
        first_commit = self.state()["refs"][REF]
        second = self.links(self.ok(self.file("b.png", b"second")).stdout)
        state = self.state()
        self.assertEqual(state["commits"][state["refs"][REF]]["parents"], [first_commit])
        self.assertEqual(self.stored(), {first[0]: "first", second[0]: "second"})

    def test_retries_when_another_agent_moved_the_ref(self):
        self.ok(self.file("a.png", b"first"))
        self.write_state(patch_failures=1)
        [path] = self.links(self.ok(self.file("b.png", b"second")).stdout)
        patches = [c for c in self.state()["calls"] if c[1:3] == ["-X", "PATCH"]]
        self.assertEqual(len(patches), 2)
        self.assertEqual(self.stored()[path], "second")

    def test_public_repository_with_public(self):
        self.write_state(visibility="public")
        self.ok("--public", self.file("a.png"))

    def test_same_named_files_get_their_own_paths(self):
        a = self.file("a/screen.png", b"left")
        b = self.file("b/screen.png", b"right")
        paths = self.links(self.ok(a, b).stdout)
        self.assertEqual(len(set(paths)), 2)
        self.assertEqual([self.stored()[p] for p in paths], ["left", "right"])

    def test_names_are_sanitized_and_labels_escaped(self):
        weird = self.file("proof\nscreen [1].png")
        result = self.ok(weird)
        [path] = self.links(result.stdout)
        self.assertTrue(path.endswith("-1-proof-screen--1-.png"), path)
        self.assertEqual(result.stdout.count("\n"), 1)
        result = self.ok("--alt", r"Step ] 2 [x] a\b", self.file("a.png"))
        self.assertTrue(result.stdout.startswith(r"![Step \] 2 \[x\] a\\b]("), result.stdout)

    # Videos.

    def test_video_gets_a_preview_and_a_visible_link(self):
        clip = self.file("clip.mp4", b"v" * 2048)
        lines = self.ok(clip).stdout.splitlines()
        self.assertEqual(len(lines), 2)
        self.assertTrue(lines[0].startswith("[![clip.mp4, animated preview]("), lines[0])
        self.assertTrue(lines[1].startswith("[▶ Play the video: clip.mp4 (2 KB)]("), lines[1])
        preview, video, play = self.links("\n".join(lines))
        self.assertEqual(video, play)
        self.assertTrue(preview.endswith("-2-clip.preview.gif"), preview)
        self.assertEqual(self.stored()[video], "v" * 2048)

    def test_same_named_videos_keep_their_own_previews(self):
        a = self.file("a/clip.mp4", b"left")
        b = self.file("b/clip.mov", b"right")
        links = self.links(self.ok(a, b).stdout)
        previews = [self.stored()[p] for p in links if p.endswith(".gif")]
        self.assertEqual(len(previews), 2)
        self.assertIn(a, previews[0])
        self.assertIn(b, previews[1])

    # --max-width.

    def test_max_width_shrinks_a_wider_png(self):
        wide = self.file("wide.png", b"x" * (11 * 1024 * 1024))
        [path] = self.links(self.ok("--max-width", "1600", wide, width=3000).stdout)
        self.assertIn("scale=1600:-2", self.stored()[path])
        self.assertTrue(path.endswith("-1-wide.png"), path)

    def test_max_width_keeps_a_narrower_image(self):
        narrow = self.file("narrow.jpg", b"unchanged")
        [path] = self.links(self.ok("--max-width", "1600", narrow, width=800).stdout)
        self.assertEqual(self.stored()[path], "unchanged")

    def test_max_width_leaves_gif_alone_with_a_warning(self):
        result = self.ok("--max-width", "1600", self.file("anim.gif", b"gif"), width=3000)
        self.assertIn("applies to PNG and JPEG only", result.stderr)
        [path] = self.links(result.stdout)
        self.assertEqual(self.stored()[path], "gif")


if __name__ == "__main__":
    unittest.main()
