# Upstream PR

Use this skill to contribute a change to an open-source project, or to a public repository of your own, the way its maintainers expect. It reads the upstream's contribution rules and AI policy, verifies the change locally, opens a draft pull request on your fork for your review, and after your sign-off squashes the commits, writes the upstream description and opens the upstream pull request on your go.

In this checkout, invoke `$upstream-pr` in Codex or `/upstream-pr` in Claude Code. `scripts/scan.sh` checks captures and text for names, emails, tokens and home-directory paths before anything is published.

For use across projects, symlink the [skill directory](skills/upstream-pr) into your personal skills directory. The repository's two discovery links point to this same source.
