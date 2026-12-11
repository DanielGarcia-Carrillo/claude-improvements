# Upstream PR

Use this skill to contribute a change to an open-source project, or to a public repository of your own, the way its maintainers expect. It reads the upstream's contribution rules and AI policy and verifies the change locally. For someone else's project it opens a draft pull request on your fork for your review, and after your sign-off squashes the commits, writes the upstream description and opens the upstream pull request on your go. For your own repository there is no fork draft: it prepares the history and description and opens the pull request on your go.

In this checkout, invoke `$upstream-pr` in Codex or `/upstream-pr` in Claude Code. [`scan.sh`](skills/upstream-pr/scripts/scan.sh) checks the branch's added text, commit messages and identities, and any description files you pass it, for emails, tokens, phone numbers, home-directory paths and session links, plus any names you give it with `--deny`. It does not read images: review captures yourself before publishing them.

For use across projects, symlink the [skill directory](skills/upstream-pr) into your personal skills directory. The repository's two discovery links point to this same source.
