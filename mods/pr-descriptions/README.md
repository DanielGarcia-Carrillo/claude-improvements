# PR descriptions

Use this skill when writing a pull request description, updating one after the PR changes, or reviewing an existing one. It's the counterpart of [pr-titles](../pr-titles). It asks agents for short descriptions that start with where the work came from, say why it matters, name the commit their checks ran at, and say what wasn't verified. It fills in a repository's PR template rather than replacing it.

In this checkout, invoke `$pr-descriptions` in Codex or `/pr-descriptions` in Claude Code. Both agents can also select the skill when they open or edit a PR.

The guidance comes from a survey of review cultures beyond GitHub's defaults: Gerrit and Google's CL descriptions, the Linux kernel and Git's patch emails, Phabricator test plans, GitLab templates, large open-source projects, code-review research, Japanese and Chinese-origin templates, and open-source AI-contribution policies. [references/research.md](skills/pr-descriptions/references/research.md) lists the sources, and [references/examples.md](skills/pr-descriptions/references/examples.md) has four descriptions written with it.

Some steps assume the owner's shared agent guides in `~/.agents/guides/` and the `pr-images` skill for bot screenshot uploads. Without them, the rest of the skill still applies.

For use across projects, symlink the [skill directory](skills/pr-descriptions) into your personal skills directory. The repository's two discovery links point to this same source.
