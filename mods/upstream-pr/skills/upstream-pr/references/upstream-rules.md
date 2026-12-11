# Reading the upstream's rules

Read these in the upstream repository, not in a fork that may be stale.
Start from its default branch; move to the base branch once the guide
names a different one. Fetch the upstream and read from its branch:

```bash
git show UPSTREAM_REMOTE/BRANCH:CONTRIBUTING.md
```

Without a clone, `gh api repos/OWNER/REPO/contents/PATH -H 'Accept:
application/vnd.github.raw'` reads one file.

Follow links: a CONTRIBUTING file is often a stub pointing at a docs site
or another repository that holds the real rules. Read those too, from the
source repository when there is one.

**Read the AI policy first.** A project that bans AI contributions ends
the work, so find that out before reading the rest. Before deciding a
project has no policy, search its docs, its guide and its organization
for "AI", "LLM" and "generated"; a policy is often a page of its own.

## Where to look

| What | Where |
|---|---|
| Contribution guide | `CONTRIBUTING*` in the root, `.github/` or `docs/`; the README's "Contributing" section; a developer guide or docs site it links to |
| AI policy | `AI_POLICY.md`, a policy page on the docs site, a section of the contribution guide, the code of conduct, the pull request template's checkboxes |
| Issue tracker | GitHub issues, or the tracker the guide names when issues are off (Trac, Jira, Bugzilla, a mailing list) |
| Agent files | `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`: they often hold the build and test commands, and sometimes rules for agents |
| Pull request template | `pull_request_template.md` in `.github/`, the root or `docs/`, or several under a `PULL_REQUEST_TEMPLATE/` folder in one of those |
| Organization defaults | The public `OWNER/.github` repository, when the project has no guide or template of its own |
| Commit format | The guide, then what `git log` on the base branch shows was merged recently |
| Checks | `.github/workflows/`, a Makefile, justfile, `tox.ini`, pre-commit configuration or package scripts: what CI runs is what to run locally. A recent pull request's checks show CI that lives elsewhere |
| Automated gates | Workflows and scripts that judge the pull request itself: its title, the template's headings, a linked issue, how many pull requests a new contributor may have open. They close pull requests without a person reading them |
| Sign-off and agreements | The guide; a DCO or CLA check on recent pull requests |
| Changelog | `CHANGELOG*`, a `newsfragments/`, `changes/` or `.changeset/` folder, a release-notes block in the template |
| How merged work looks | The last ten or so merged pull requests |

```bash
gh pr list --repo UPSTREAM --state merged --limit 10 --json number,title,additions,deletions,author,baseRefName,isCrossRepository
```

```bash
gh pr view NUMBER --repo UPSTREAM --json title,body,commits,files,statusCheckRollup
```

Read two or three of those in full, from forks (`isCrossRepository`) when
there are any: those are outside contributors. They show the size, tone
and level of detail that gets accepted, which the written rules often
don't. Their checks show whether a sign-off or agreement bot runs.

## What to take from them

- **Base branch.** Some projects take pull requests on `dev` or `next`,
  not the default branch.
- **Before a pull request.** Whether an accepted or triaged issue must
  exist, whether issues are claimed, whether large changes need a
  discussion first, whether new contributors need a maintainer to vouch
  for them or are limited in how many pull requests they may open.
- **The tracker's own steps,** when it isn't GitHub: the state a ticket
  must be in, and what to update on it once the pull request exists.
- **Title format.** Often the commit subject; sometimes it must carry an
  issue number, and a bot checks.
- **Commit format.** Subject style, prefixes, line length, trailers, and
  whether the project squash-merges, wants one commit, or wants a curated
  series.
- **Checks to run.** The exact commands, and which only run in CI.
- **Tests expected.** Where they go and what counts as covered.
- **Changelog.** Whether an entry is needed, always or only for some
  changes, and its format.
- **Template.** Which one applies, and every section and checkbox in it.
- **Sign-off.** A `Signed-off-by` line on each commit (DCO) or a
  contributor agreement (CLA). Both are for the user to do.
- **AI policy.** One or more of:
  - *Banned.* The project doesn't accept AI-generated or AI-assisted
    contributions. Stop.
  - *Disclosure required.* Note the exact form: a template checkbox, a
    sentence in the description, a commit trailer such as `Assisted-by:`.
    Note what it forbids too: some projects require a sentence and forbid
    any AI trailer. When it says nothing about trailers, note whether
    recent commits carry any.
  - *Limits.* Common ones: the person must write the description or the
    commit messages; AI must not write review replies; no AI work on
    issues set aside for newcomers; no autonomous agents.
  - *Silent.* No policy found. This skill's defaults apply.
- **Anything unusual.** A code of conduct clause, a license header, a
  rule about generated files.

When two sources disagree, the more specific and more recent one wins; say
which you followed. When a rule is unclear and costly to get wrong (the AI
policy, the sign-off), ask the user; don't guess.

## The upstream contract

Show the user this, filled in, with a link or path for each line that came
from the project's own text. Mark a line "not stated" when nothing says.
When the project bans AI contributions, show only the first and the AI
policy lines.

```text
Upstream:        owner/repo, base branch, where issues are tracked
Before a PR:     issue or discussion needed? existing issues and PRs found
Automated gates: what a bot checks or closes, and limits on new contributors
Commits:         format; one commit, a series, or squash-merged
PR title:        format
Checks to run:   commands; what only CI can run
Tests:           what the project expects for this kind of change
Changelog:       needed, needed for some changes, or not; and where
PR template:     path; sections and checkboxes to fill
AI policy:       banned, or: disclosure in this form; limits; trailers; silent
Only you can do: sign-off, agreement, opening an issue, first-person checkboxes
Recent PRs:      typical size and shape of merged ones
Unusual:         anything else a contributor would trip over
```
