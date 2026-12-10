# PR images

GitHub App bots can't attach images to pull request comments: GitHub's upload
needs a signed-in browser, and its APIs have no upload endpoint for comment
attachments. This skill gives agents that act as a bot, such as Claude Code
and Codex, another way to show screenshots, visual diffs and screen recordings
in PR descriptions, comments and reviews.

[`pr-images`](skills/pr-images/pr-images) commits the files to the same
repository under `refs/agent-assets/main`, through the Git Data API, and
prints Markdown image lines linked by commit SHA. The files keep the
repository's visibility. Videos also get an animated GIF preview and a
visible link to the video, because GitHub doesn't play a video stored in a
repository. See
[SKILL.md](skills/pr-images/SKILL.md) for usage and limits.

In this checkout, invoke `$pr-images` in Codex or `/pr-images` in Claude Code.
For use across projects, symlink the [skill directory](skills/pr-images) into
your personal skills directory. The repository's two discovery links point to
this same source.

## Why a hidden ref

| Option | Shows inline | Private access | Cost |
|---|---|---|---|
| `refs/agent-assets/main` (this) | yes | repository readers only | repository size grows |
| Orphan branch | yes | repository readers only | cloned by default, listed as a branch, can start push workflows |
| Files on the PR branch | yes | repository readers only | land in `main` on merge |
| Release assets | yes | repository readers only | a release and tag for each upload |
| Actions artifacts | no, a zip download | repository readers only | expire |
| Signed object-storage links | yes, through Camo | anyone holding the proxied link | links expire; a bucket and signer to run |

## Live checks

[`tests/live-access.sh`](tests/live-access.sh) checks the access claims
against GitHub. It needs the App's key and network access, so
`mise run verify` doesn't run it:

```bash
AGENT_GITHUB_APP=dgc-agent mods/pr-images/tests/live-access.sh \
  --repo OWNER/PRIVATE_REPO --other-repo OTHER_REPO_NAME --ci
```

It uploads a 1-pixel PNG and checks that the bot can read it, that anonymous
requests and a valid App token scoped to another repository get 404, that
GitHub's Markdown renderer doesn't proxy it through Camo, and that it isn't a
branch or in a default clone. `--ci` also checks that a push to the ref
starts no workflow run while the same push to a branch does.
