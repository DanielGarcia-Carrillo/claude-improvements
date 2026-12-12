# Shared GitHub Actions

Composite actions that projects built from the [baselines](../baselines/README.md)
**reference from here instead of copying**. A fix lands once, here, and each
project takes it by moving one pin.

| Action | What it does |
|---|---|
| [`playwright`](playwright/action.yml) | Installs Playwright's browsers and their Ubuntu packages, reusing the calling repository's cached browsers and `.deb`s from main, and bounds the install time |
| [`agent-github`](agent-github/README.md) | Makes one GitHub API call as the dgc-agent app, dispatched by a session that can't hold its token |

## Using one

Pin the commit, like any third-party action, with the branch in the comment:

```yaml
- uses: DanielGarcia-Carrillo/claude-improvements/actions/playwright@<commit> # main
```

The repository is public, so private projects can use it with no token. A
composite action runs in the caller's job: `actions/cache` keys, `pnpm` and
`GITHUB_EVENT_NAME` are the calling project's, never this repository's.

## Updating the pin

This repository has no release tags, so Dependabot can't propose a newer
commit. When an action here changes, move each project's pin to a commit on
`main` that has the change (`git ls-remote https://github.com/DanielGarcia-Carrillo/claude-improvements main`).
The templates' pins move in the same pull request as the change, or the one
right after it: the web template's `playwright` pin and the general template's
`agent-github` pin in `general/files/.github/workflows/agent-github.yml`.

## Changing one

Shell checks read these files like any composite action (`mise run verify`).
The scaffold workflow runs the web template's pinned copy, as a project
would, so a change here is exercised end to end once the template's pin
moves to it.
