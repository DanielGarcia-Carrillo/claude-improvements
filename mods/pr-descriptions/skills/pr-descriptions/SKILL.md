---
name: pr-descriptions
description: Use when writing the description (body) of a new or draft pull request, including the body passed to gh pr create or gh pr edit; when updating it after new commits or a change of scope; or when reviewing or rewriting an existing PR description. Not for PR titles (use pr-titles), commit messages, or reviewing the code itself.
---

Write the description for a reviewer who hasn't seen the work. The diff already shows what changed. Tell them what the diff can't: why the change is worth making, what it does for users or the codebase, how you know it works, what could go wrong, and which parts need the closest review. Ground every sentence in the diff at the current head, the linked issue and the checks that actually ran.

Draft the description first, then the title with `pr-titles`. Don't repeat the title as the first line.

## Before you write

- **Template:** look for `pull_request_template.md` (any case) in the repo's top-level `.github/`, `docs/` or root, or a `.github/PULL_REQUEST_TEMPLATE/` folder, then in the owner's `.github` repository. Ignore copies inside fixtures or scaffolds. If there is a template, fill it in: keep its headings, order and checkboxes, and write "N/A" with a reason for a section that doesn't apply. Leave out only sections the template marks optional. Tick only true boxes; leave a box that doesn't apply, such as a CLA acknowledgment on a fork-internal PR, unticked with a one-line reason.
- **Contribution rules:** read `CONTRIBUTING`, any AI policy, and how the repo links issues. For a PR to a third-party project, or one handled with the `upstream-pr` skill, that skill wins wherever the two differ: the upstream's template, AI policy and disclosure format, and no attribution line. If `upstream-pr` isn't installed, ask Daniel before writing a PR to a third-party project.
- **Visibility:** check the base and head repositories (`gh repo view <owner>/<repo> --json visibility`); treat the PR as public if either is. Public PRs get none of the private project names, packages or domains your global instructions list, no Linear issue key, no private Linear URL and no session ID. Use the generic wording those instructions give for a private project. Describe a private origin generically ("while reviewing an in-house project's PR"). Never describe an undisclosed vulnerability in a public PR.
- **Where the text ends up:** on the base repository, `gh api repos/<owner>/<repo> --jq '{squash: .squash_merge_commit_message, merge: .merge_commit_message}'`. With `PR_BODY`, or if you can't tell, the description becomes the commit message: write it as one and keep review-round notes out of it. With `COMMIT_MESSAGES`, the commit messages become history, so they need the same care.
- **Issue:** if the work should be tracked and has no issue yet, file one first, triaged under `~/.agents/guides/issue-triage.md` (a GitHub issue in a public repo, Linear for Linear-tracked work).

## What to write

Keep it short: this applies to every description, not only long ones. Aim for something a reviewer reads in two minutes: an opening of three to five sentences and, at most, about five one-line bullets per section. A PR that makes one small change needs two or three sentences, the issue line, a checks line and the attribution line. Add a section only when it carries something the reviewer needs, and leave out detail the code, README or commit messages already hold.

1. **Opening paragraph, with no heading above it.** Start with where the work came from: Daniel's request or suggestion, review feedback (link the thread or comment), an agent's finding, or the larger workstream it belongs to (name the parent issue, PR or stack). Then the problem or goal and its effect, then what this PR does about it. Some reviewers read only this, so it should let them judge whether the change should exist. Summarize the issue rather than linking it bare.
2. **Changes**, for multi-part PRs only. One bullet per logical change, stated as an outcome, not a file-by-file walkthrough. For a multi-commit PR, group the bullets by commit, in order. For a behavior change, give before and after, and say what users can no longer do. Name deliberate non-goals and deferred follow-ups in one line, so an omission doesn't read as a bug.
3. **Where to start reviewing**, for large, mixed or generated diffs. Point at the core change, say which parts are mechanical, and say how generated files were produced so the reviewer can rerun the step instead of reading it.
4. **Checks.** What ran, at which commit, and the result: local verify or smoke (CI may not have run yet), commands, manual steps, benchmarks with the command that reproduces them, and the test that fails before the fix. Don't list suites CI already reports. If CI is red for a reason unrelated to the diff, say so. Evidence from a patch-identical commit counts if you name it and how you matched it (`git range-diff` or `git patch-id`). Say what wasn't verified and why, if a reviewer would otherwise assume it was.
5. **Risk and rollout**, only when the change has any of these: migrations, changed defaults, compatibility breaks, deploy order, feature flags, security surface, new load. Say how to revert or recover.
6. **Screenshots and video** wherever the change is visible: UI, rendered docs, visible CLI or TUI output, visual-regression diffs, or an interaction that is easier to watch than describe. Usually one or two images, or one short recording (under about 15 seconds) for a flow, chosen to show clearly what the feature is: the state a reviewer would otherwise have to run the branch to see, or a before and after when the change is a difference. Don't show every state; full coverage belongs in Storybook stories and visual tests. Add a variant such as dark mode or a narrow viewport only when that variant is what changed. Reuse what the PR already produces, even if it partly duplicates it: a story's main state, a Playwright screenshot, or a Playwright video of the flow. Give each image a sentence saying what to notice, and crop to what matters. Leave them out for changes nothing visible depends on.
   - **Uploading:** an agent posting as a GitHub App bot (dgc-agent) can't use GitHub's uploads; use the `pr-images` skill and paste the Markdown it prints. Pass `--max-width 1600` for ordinary screenshots, but not for visual-regression evidence, which needs exact pixels. A person's session can use `gh pr create` or `gh pr edit` with `--attach '<path>#<alt text>'` and `--body-file`.
   - **Public repos:** every upload is public. Check every frame for tokens, personal data, private repository names and in-house project names first.
7. **Open questions**, only when you want something specific: a direction check, a decision, or "for discussion".
8. **Issue links.** For GitHub issues, `Refs #n` or `Part of #n` plus one line on what this PR contributes. For Linear-tracked work, a `Linear: ABC-13, ABC-15` line with the issue URLs and one line per issue on what landed. A follow-up to another PR names it plainly ("Follow-up to #73"). Never put a closing word (close, fix, resolve or complete, in any form) in front of an issue number, issue URL or Linear key, in the title, body or commits, even for a complete fix: GitHub and Linear both act on it. "Fix" as an ordinary verb elsewhere is fine.
9. **Attribution.** End the text you write with the line for the agent that wrote it: `🤖 Generated with [Claude Code](https://claude.com/claude-code)` or `🤖 Generated with [Codex](https://openai.com/codex)`. The only exception is a PR handled with `upstream-pr`.

Use `##` headings only when there are two or more later sections. Write American English in short, plain sentences, with one term per concept and no idioms, decoration or emoji beyond the attribution line. Keep a diagram only if it shows something the text doesn't, and make sure it agrees with the text. Put GitHub handles in backticks: a bare @mention notifies, and notifies again if the text becomes a commit. Pass the body from a file: `gh pr create --body-file <file>` for a new PR, with `--draft` when the repository's rules call for one (Daniel's shared PR guide sets when), or `gh pr edit <n> --body-file <file>`. With Graphite, open the PR with `gt submit --no-edit`, then set the body with `gh pr edit`.

## Review evidence

An independent reviewer posts their own record on the PR against the full head SHA (see "Recording an independent review" in `~/.agents/guides/pull-requests.md`). The description may link that record and name the SHA it covers. Don't state a review verdict or its findings unless you link the reviewer's record. If a review left no record on the PR, ask the reviewer to post one rather than summarizing it yourself.

## Draft PRs

Open a PR as a draft only when it isn't ready for review yet, or when the repository's rules ask for drafts. In a draft, say what state it is in and what is missing before it is ready. Base that on the readiness routes in the shared PR guide, not on a guess. The agent that marks the PR ready removes the note in the same step, or asks the PR's owner to.

## Updating after the PR changes

After every push, re-read the description against the new head.
- Rewrite it in place to describe the PR as it now stands. Don't append "Update:" sections.
- Re-run each check at the new head, or leave its result labeled with the older commit it ran at.
- Refresh screenshots the change made stale.
- Put the round's delta in a PR comment, based on `git range-diff <old-head>...<new-head>` rather than memory, and say which feedback is still open. That includes what changed since Daniel's approval; the shared guide also allows it in the description, but use a comment when the body becomes the commit message.
- Leave blocks that tools manage exactly as they are, such as CodeRabbit's summary between its HTML comment markers or a stack table. They stay after the attribution line; edit only your own text.

Before editing the description of a PR another session owns, ask that session. Ask Daniel before editing a PR under his account that no agent owns, or any PR you weren't asked to change.

## Reviewing an existing description

Check these, most severe first. Report each finding with its number, the quoted text, the evidence and a rewrite. Items 1 to 4 are high and block readiness; 5 to 7 are medium; 8 and 9 are low or nit.

1. Claims the diff doesn't support: changes, tests or fixes that aren't there, and claims about other PRs, threads or replies that don't hold.
2. Significant changes the description doesn't mention: removed behavior, migrations, new dependencies, changed defaults, security-relevant code.
3. Stale or vague checks: evidence that ran at an older commit but reads as covering the current head, evidence with no commit named, "tested" with nothing named, or no word on what wasn't tested. A result clearly labeled with the older commit it ran at is fine, as long as the gap is stated.
4. Rule breaks: a closing word before an issue reference, a private name or key in a public PR, a missing or wrong attribution line, an unlinked review verdict, secrets or personal data.
5. No why, or a why that is only a link, or no word on where the work came from.
6. A risky change with no risk, rollout or revert note.
7. Unfilled template text, deleted template sections or untrue checkboxes.
8. Review-round chatter ("addressed comments", "rebased") in text that becomes history: the body or the commit messages, depending on the merge setting.
9. Restating the diff, bloat (sections the change doesn't need, bullets that repeat the README), nowhere to start on a large PR, or a visible change with no screenshot.

When you rewrite someone else's description, don't speak for them. Keep their checks labeled with the commit they named, label checks you ran as yours, and list what the author must confirm. For a merged PR, report findings but don't rewrite it unless asked.

Don't flag a compliant `Linear:` line, the attribution line, or a filled template's required headings.

## Examples

### Opening paragraph

- Bad — This PR updates `runstore.go` and `filter.go` and adds tests.
- Good — Eighteen unit tests fail on upstream develop since the any-store v2 switch. This PR fixes them.
- Best — Restoring "Unit test" on fork PRs (#5) showed unit tests failing on upstream develop. Most come from the any-store v2 switch, and four are real bugs, not stale tests. One commit per cause, so most can go upstream on their own.

The last version says where the work came from and why it matters, warns that some fixes change behavior, and tells the reviewer how the commits are organized.

### Checks

- Bad — Tested locally. All tests pass.
- Good — `mise run verify` passes at `5ec8065`.
- Best — `mise run verify` passes at `5ec8065`: spelling, shell checks and 70 pr-queue tests. The browser code in `public/` has no tests; I clicked through the header buttons and Shift+Enter in Chrome.

Naming the commit tells the reviewer whether the evidence still applies. The last version also says what ran and names the gap, which tells them where to look.

### Issue links

- Bad — Fixes #31
- Good — Refs #31
- Best — Part of #31: adds the collector; wiring it into the Python template follows.

"Part of" plus one line tells the evaluator what remains before the issue can close.

[references/examples.md](references/examples.md) has four full descriptions written with this skill, one per kind of PR. [references/research.md](references/research.md) has the sources behind this guidance.
