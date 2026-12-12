# claude-improvements

This project exists to improve the UX of the Claude desktop app (the Code
tab), mainly through Claude Code mods: plugins, hooks, skills, status lines,
panes and similar customizations, plus any settings or tooling that support
them.

## Repository

- Remote: `origin` is the public GitHub repo
  [DanielGarcia-Carrillo/claude-improvements](https://github.com/DanielGarcia-Carrillo/claude-improvements).
  It is public, so never commit secrets, tokens or personal data.
- Default branch: `main`. Work goes on a branch and lands through a PR.
- Push or open a PR only when Daniel asks. Never push to `main` directly.
- Mods live under `mods/<name>/`. Before opening a PR, run
  `claude plugin validate mods/<name>` and `claude plugin test mods/<name>`.
- `actions/` holds shared GitHub Actions that projects reference by commit
  (`DanielGarcia-Carrillo/claude-improvements/actions/<name>@<commit>`),
  never copy; see [actions/README.md](actions/README.md). When one changes,
  move the templates' pins (web `playwright`, general `agent-github`) and the
  scaffold workflow's together.
- `baselines/` holds starting points for new projects (principles, kickoff
  questions, agent-file skeletons, web and Rust templates); start at
  [baselines/README.md](baselines/README.md). After changing a template,
  copy it to a scratch directory and run its verify command there.
- Write American English in prose, comments and test names. Run `mise install`
  once, then `mise exec -- typos` to check the repository.
- Run `mise run bootstrap` in each checkout to install Git hooks, and
  `mise run verify` before handing off: spelling, ShellCheck, shfmt and
  actionlint, including the templates' hidden hooks, workflows and composite
  actions, then the scaffold and coverage checker regression tests, every
  mod's `claude plugin test` suite with a pinned Claude Code
  (`mise run mods:test`), the tests in `tests/` (including mods' shell
  scripts, run against fakes), and pr-queue's lint, format and tests with
  coverage floors (`mise run pr-queue:check`). CI's quality workflow runs
  the same `mise run verify` on every PR.
  `mise run shell:fix` formats shell files; `mise run shell:check` checks them.
  ShellCheck's six extra checks are in `.shellcheckrc`. Keep suppressions
  local and explained; do not lower the severity threshold to hide them.
