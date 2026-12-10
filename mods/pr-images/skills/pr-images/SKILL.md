---
name: pr-images
description: Use when an agent acting as a GitHub App bot (such as dgc-agent) needs to show screenshots, visual-regression diffs, other images or a screen recording in a GitHub PR description, PR comment, review or issue comment. Bots can't use GitHub's drag-and-drop upload; this stores the files in the repository under a hidden ref and prints Markdown that renders them.
---

# Images and videos in PR comments from a bot

GitHub's drag-and-drop upload (`github.com/user-attachments/...`) needs a
signed-in browser, and no REST or GraphQL endpoint uploads comment
attachments, so an App token can't use it. Never get around that with a
person's login, SSH key or browser session.

Instead, run `pr-images` (next to this file). It commits the files to the
same repository under `refs/agent-assets/main` and prints one Markdown line
per file, linked by commit SHA. That ref isn't a branch: default clones,
branch lists, branch rulesets and push workflows all ignore it.

```bash
"$SKILL_DIR/pr-images" --pr 123 --alt "Settings page, dark mode" shot.png
# ![Settings page, dark mode](https://github.com/OWNER/REPO/blob/<sha>/pr-123/2026-12-10/<id>-shot.png?raw=true)
```

`$SKILL_DIR` is this skill's directory, for example
`~/.agents/skills/pr-images`. Put the output into the body you pass to
`gh pr comment`, `gh pr create`, `gh pr edit` or a review. Options:
`--repo OWNER/REPO` (default: the current checkout's repository), `--pr N`
(groups files by PR), `--alt TEXT` (default: the file name), `--public`,
`--max-width PX`.
Run it in an agent session, with `AGENT_GITHUB_APP` set.

## Files

- Images: PNG, JPEG, GIF or WebP, up to 10 MB each. Crop to what matters;
  prefer PNG for UI. GitHub serves every file at full size and only scales
  it on screen, so pass `--max-width 1600` for ordinary screenshots: it
  shrinks wider PNG and JPEG files with ffmpeg. Leave it off for
  visual-regression evidence, which needs exact pixels.
- Videos: MP4, MOV or WebM, up to 100 MB. GitHub plays only videos uploaded
  through its web UI and shows any other video as a bare link, so the script
  also makes an animated GIF of the first 15 seconds with ffmpeg
  (`PR_IMAGES_PREVIEW_SECONDS` changes it). The GIF shows inline, with a
  visible "▶ Play the video" link to the video below it.

## Who can see them

- **Private repository:** only people with read access, as for its code.
  Requests with no session, or with a token that lacks access to the repo,
  get 404, and GitHub doesn't copy the files to its anonymous image proxy
  (Camo). Email notifications show a broken image, as they do for GitHub's
  own private attachments.
- **Signed links:** a signed-in viewer who opens a file is redirected to a
  `raw.githubusercontent.com/...?token=...` URL. Anyone given that URL can
  open the file without signing in until the token expires, as with GitHub's
  own private attachments. The stored `github.com/.../blob/...` link never
  works without access.
- **Public repository:** anyone. The script refuses unless you pass
  `--public`. Look at every frame first for tokens, personal data, private
  repository names and in-house project names that must stay private.
- **If a private repository goes public,** every file stored this way goes
  public with it.
- **If something sensitive was uploaded,** treat it as exposed. Rotate any
  secret it shows, and tell Daniel. Removing the file isn't possible from
  here: links name a commit, and GitHub keeps serving a commit by its SHA
  after its ref is gone, so deleting or rewriting the ref doesn't help.
  Purging it needs Daniel and GitHub Support.
- Linear can't load these files, because they need a GitHub session. In a
  Linear comment, link the PR comment that shows them.

## Don't

- Rewrite, force-move or delete `refs/agent-assets/main`: older links point
  at commits reachable only through it. Removing it is Daniel's call.
- Commit evidence images to a PR branch or an orphan branch instead.
