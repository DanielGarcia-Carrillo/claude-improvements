# Shared PR workflow

Use one branch per pull request and one independently reviewable outcome per pull request. A single outcome may cover several issues. Keep its implementation, tests, documentation and rollout wiring together when the same reviewer can assess them and they can be rolled back together.

Split work when it needs independent ownership, review, rollout, release or rollback. When either arrangement would work, weigh the cost of another review, private CI run and preview deployment. Reuse an open PR when the change fits its purpose and the owner agrees. Preserve active PRs and their review history when grouping future work.

Link each covered issue and describe its contribution. See "Linking issues" below for how. Follow the repository’s required checks, capture validation and review against the exact PR head, and retain its approval and publication rules.

To show screenshots, visual diffs or recordings in a PR description, comment or review as the `dgc-agent` bot, use the `pr-images` skill (`~/.agents/skills/pr-images`); bots can't upload GitHub attachments.

## Linking issues

In public repositories the issues are GitHub issues, not Linear. A pull request references the issues it covers with `Refs #n` or `Part of #n`, plus one line on what it contributes. Never use GitHub closing keywords (`Fixes`, `Closes`, `Resolves` and their variants) in a PR body, title or commit message: a merge would close the issue without anyone checking it, and one PR often covers only part of an issue. Whether the issue is done is decided afterwards by an independent evaluator, following the shared issue-completion guide.

## Recording an independent review

Before relying on an independent review, verify that the reviewer posted evidence on the PR for the exact head. The reviewer owns the GitHub review or comment and records the full commit SHA, scope, concrete checks or source evidence, and findings with their severity and disposition. If there were zero findings, say so explicitly and describe what was examined. Distinguish reviewer-run checks from the implementer’s results. In private repositories, a session-based reviewer includes their own session ID. Omit internal session IDs from public PRs. For a review service such as CodeRabbit, link its completed, head-specific review. Link the reviewer’s PR record when citing the verdict for readiness or merge. Agent verifiers, Claude or Codex, write that record in the format under “Verifier evidence comments” below.

### When a CLEAN verdict carries over to a new head

A CLEAN verdict is for one commit. It carries over to a later head without a new full verify in two cases (Daniel, 2026-12-10):

- **Pure rebase:** `git range-diff <verified-sha>...<head>` shows no change to the PR's own commits.
- **Small requested fixes:** every change since the verified commit is a small fix that someone explicitly asked for on that PR. That covers Daniel's feedback, and a reviewer's nonblocking (medium, low or nit) suggestions. Each fix must be about the size the request implies, typically a few dozen lines, plus the call sites, tests and docs it forces. Nothing else may have changed. The exclusions in "When an approval carries over" apply here as well: no change to architecture or design, a public interface or contract, a stored format or baseline key, a dependency, security or permissions, CI or deployment, or data handling.

For small requested fixes, a delta check replaces the full verify. An agent other than the fixes' author reviews only the diff from the verified commit to the head (`git diff <verified-sha> <head>`). That's the orchestrator or the original verifier; in a session with no orchestrator, a fresh session reviewing only the delta. The delta check confirms each change matches its request and nothing else changed. It also confirms the required local checks pass at the new head. It then posts its record in the verifier comment format below with `scope=delta`, at the new head. The Reviewed line names the CLEAN it carries over from, and Earlier comments maps each request to its commit. The verdict is CLEAN, or FINDINGS with the reason the carry-over fails.

A fix for a blocking (critical or high) finding still needs that verifier, or a fresh one, to confirm the fix. The re-verify can be limited to the finding and the delta unless the fix grew beyond it. Anything larger, unrequested, or unclear gets a full verify at the new head.

## Verifier evidence comments

Every agent verifier, Claude or Codex, records its review in this format. It goes once as a comment on the PR and once as a shorter verdict on the Linear issue, when the work has one. Post both through the `dgc-agent` app. Orchestrators and the PR queue read the first two lines, so keep them exactly as specified. Everything else is for people, who should be able to read the verdict and every finding without expanding anything.

### PR comment

````markdown
**Verify <short-sha>: <CLEAN|FINDINGS>** · <Claude Code|Codex> verifier
<!-- verify:v1 verdict=<CLEAN|FINDINGS> head=<full head sha> base=<full merge-base sha> blocking=<n> nonblocking=<n> outstanding=<n> scope=<full|delta> reviewer=<claude-code|codex> session=<session id, or - on public repos> waiting_on=<comma-separated gates, or none> -->
**<n> outstanding blocking comments**
<n> nonblocking (<n> medium, <n> low, <n> nit)
Earlier comments: <none outstanding | n outstanding>

**Action items to merge:** <nothing this verifier can see, or the list below>
- <gate>: <its state, about 10 words>

<agent> (<model>), fresh context · <full PR, n commits, n files | delta since CLEAN `<short>`, n commits> · `<branch>` at `<short head>` vs `<base branch>` (merge base `<short>`) · session `<id>`
**Focus:** <the orchestrator's question> → <one-sentence answer>.

### Findings

1. **[<severity>] [blocking]** `<path>:<line>`: <what is wrong, one sentence>.
   - **Fails when:** <concrete scenario>.
   - **Fix:** <suggested fix>.
2. **[<severity>] [nonblocking]** `<path>:<line>`: <what is wrong, one sentence>.
3. **[<severity>] [nonblocking]** `<path>:<line>`: <one sentence> (still open from verify `<short>`).

<details><summary>Details for findings 2–3</summary>

2. **Fails when:** <concrete scenario>. **Fix:** <suggested fix, or the disposition>.
3. <longer explanation, only if one line wasn't enough>.

</details>

### Earlier comments

**Outstanding: <none | n, listed below>.**

| # | From | Comment | Status |
|---|---|---|---|
| 2 | verify `<short>` | [medium] <short title> | **Deferred**: <task link> |
| 3 | verify `<short>` | [nit] <short title> | **Accepted as is**: <why that's justified> |
| – | Daniel, review | "<short quote>" | **Answered**: <how> |
| – | CodeRabbit | <short title> | **Outstanding**: <who owes what> |

<details><summary><n> fixed since the last verify</summary>

| # | From | Comment | Fixed in |
|---|---|---|---|
| 1 | verify `<short>` | [low] <short title> | `<short>` |

</details>

<details><summary><b>Input that shaped this review</b>: <gist in a few words></summary>

- <Daniel | agent/session>, <where, date>: <decision or instruction, quoted or paraphrased> → <how it changed what counts as done>.

</details>

<details><summary><b>Checks I ran</b>: <n> commands, <all as expected | n failed></summary>

Run by this verifier in a detached worktree at `<short head>`.

| Command | Result |
|---|---|
| `<command>` | <passed, exit 0, counts> |

</details>

<details><summary><b>Implementer's results</b> (reported, not rerun)</summary>

- `<command>`: <result>, from <the handoff or PR body, with link>.

</details>

<details><summary><b>What I read</b></summary>

- <files, surrounding code, issue criteria, comments, docs consulted; for a re-verify, what each new commit changed>.

</details>

🤖 Generated with [Claude Code](https://claude.com/claude-code)
````

**The first two lines are the contract.**

- Line 1 is the verdict, unchanged from earlier verdicts so existing greps keep working: `**Verify <short-sha>: CLEAN**` or `**Verify <short-sha>: FINDINGS**`, then ` · ` and the reviewer label. Use the first 8 characters of the head SHA. CLEAN means no unresolved blocking findings, whether new or outstanding from an earlier verify; otherwise FINDINGS.
- Line 2 is the machine marker, an HTML comment that GitHub doesn't render: `<!-- verify:v1 ` and then `key=value` pairs in the order shown, separated by single spaces, with no spaces inside a value, ending ` -->`. SHAs are full 40-character SHAs. `outstanding` counts earlier blocking findings that are still unresolved. A parser should read line 2 when it is there and fall back to line 1 for older verdicts:

  ```text
  ^\*\*Verify ([0-9a-f]{7,40}): (CLEAN|FINDINGS)\*\*
  ^<!-- verify:v1 ([^>\n]*)-->$
  ```

  Then split the captured text on spaces into pairs matching `^([a-z_]+)=(\S+)$`. Checking the pairs in code rather than with a repeated group keeps the match linear.

- Lines 3 to 5 are the counts, one per line, for people. The first counts unresolved blocking findings, new or outstanding from an earlier verify.
- After a blank line, so it stands apart from the counts, **Action items to merge** lists every gate still open at this head, whoever owns it, one list item per gate:
  - this review's blocking findings, and outstanding earlier comments;
  - Daniel's approval or re-approval (say whether a change since his approval looks material);
  - the PM's ADR approval;
  - required CI that is pending, failing or not yet run (a draft skips some jobs);
  - a merge conflict, an unmerged stacked parent, or an explicit hold.

  Check them at posting time (`gh pr view <n> --json reviewDecision,reviews,mergeable,statusCheckRollup`, `gt parent`). Give each one's state in a few words, such as "CI: 2 of 9 required checks pending". Write "nothing this verifier can see" on that line only when none is open. The marker's `waiting_on` names the same gates from this fixed list: `findings`, `comments`, `daniel-approval`, `adr-approval`, `ci`, `conflict`, `parent`, `hold`, or `none`.

**Length.** Everything outside the `<details>` blocks stays under about 25 lines and 2,000 characters, however many findings there are. Nobody should have to scroll past a review to reach the next comment. When the visible part runs over, shorten the sentences or move the text into a `<details>` block; never drop a finding or a gate to make it fit.

**Sections.** Keep the order. Omit a section that would be empty, except Findings ("None." when there are none) and Earlier comments on a re-verify. Omit **Focus** when there was none.

- **Reviewer line:** one line for agent, model, scope, branch and base. Leave the account of what each commit changed for **What I read**.
- **Findings:** use the severity policy and its `[severity] [blocking|nonblocking] path:line` format. Every finding is one visible sentence of about 30 words at most. Only blocking findings show **Fails when** and **Fix** under them. For the rest, put **Fails when** and **Fix** (required for medium) and any longer explanation in the one `<details>` block under the list, keyed by number. A finding that is still open from an earlier verify is listed here once, marked "(still open from verify `<short>`)", and not repeated under Earlier comments.
- **Earlier comments:** cover earlier verifier findings by number, plus unresolved comments from Daniel, other agents and review bots (CodeRabbit, Copilot). The **Outstanding** line always says how many are still open. The visible table holds only the rows not marked **Fixed**, each with one of:
  - **Deferred**, with a link to the task created for it;
  - **Accepted as is** or **Rebutted**, with the reason that's justified;
  - **Answered**, saying how;
  - **Outstanding**, saying who owes what.

  Fixed rows go in the collapsed "fixed" table, with the commit and no proof beyond what fits in its cell.
- **Input that shaped this review:** decisions that came from outside the PR thread, such as a Linear comment, a chat with Daniel or another agent's handoff, with where they came from. Collapsed, with the gist in its summary.
- **Evidence:** goes in the `<details>` blocks, with the gist in each summary line so it says something while collapsed. Keep what this verifier ran apart from what the implementer reported. Never present an implementer's result as your own, and say what you didn't run.

**Superseded records.** One review is current per PR. After posting a new record on a PR, the verifier hides its own earlier verify comments there as outdated: GraphQL `minimizeComment` with `classifier: OUTDATED`, through the `dgc-agent` app. Their text stays and the API still returns them, so the PR queue and the history are unaffected. Never hide a comment by anyone else, and never edit an earlier record.

**Public repositories:** write `session=-` and leave the session out of the reviewer line. Leave out Linear keys and the names of private projects (see the global rules). On private repositories, include the session ID.

**Footer:** end with the agent's line: `🤖 Generated with [Claude Code](https://claude.com/claude-code)` or `🤖 Generated with [Codex](https://openai.com/codex)`.

### Linear verdict

Linear doesn't render `<details>` or hidden comments, so the verdict there is short and links to the PR comment for the evidence:

````markdown
**Verify <short-sha>: <CLEAN|FINDINGS>** · <Claude Code|Codex> verifier
**<n> outstanding blocking comments**
<n> nonblocking
Earlier comments: <none outstanding | n outstanding>

**Action items to merge:** <nothing this verifier can see, or the list below>
- <gate>: <its state>

Head `<full head sha>` on `<branch>`, merge base `<short>`. Session `<id>`. Evidence: <PR comment permalink>.

Findings:
1. **[<severity>] [blocking|nonblocking]** `<path>:<line>`: <one line>.

Outstanding: <none | the open rows from Earlier comments, each with its task link or reason>.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
````

When there is no PR yet, post the full template on Linear instead and leave out the `<details>` tags and the marker.

## Moving a draft PR to ready for review

For PRs you manage, the agent responsible for readiness (the orchestrator in a coordinated project) may mark an open draft **ready for review** without asking Daniel again when **either** of these conditions holds:

- **Daniel approved the draft.** Verify that Daniel personally submitted an effective GitHub approval while the PR was a draft and that it covers the change being promoted. Agent-attributed activity under his login does not count. This route does not require a second independent review to start PR builds.
- **An independent reviewer reviewed the change.** A separate reviewer session or a completed CodeRabbit review qualifies. Fix every critical or high finding and verify the fixes on the current PR head. For each medium, low or nit, record how it was addressed or link the discussion and its disposition. A skipped review or a review request alone does not qualify.

Before changing the status, confirm the live PR is still a draft, the evidence applies to its current head, the required local checks passed, and there is no explicit hold on making it ready. Use the authorized GitHub identity to mark it ready once so the normal PR builds start. Record which route qualified. Readiness alone grants no approval to merge, release or deploy; those gates still apply.

## Merging after Daniel’s GitHub approval

In Daniel’s repositories, including Festival, the agent responsible for merging uses the verified `dgc-agent[bot]` GitHub App to merge an open, non-draft, App-authored PR as soon as Daniel’s effective GitHub approval covers the change and the gates below pass. His approval is the go-ahead to merge. Verify the repository owner, PR author and App identity. Repository rules, role restrictions, required independent reviews, design approvals and explicit holds still apply.

1. Verify Daniel’s GitHub account and his effective, undismissed approval. Identify the exact commit he reviewed. A review written by an agent through his account does not qualify. Compare the reviewed commit and base with what would ship now, including the effects of base updates. Decide whether the approval still covers it under "When an approval carries over" below. If the approval, its coverage, or CI evidence cannot be established, hold the merge.
2. When Daniel’s approval or re-approval is the only remaining gate, notify him immediately on GitHub. First check the live head, effective reviews, outstanding reviewer requests and existing approval mentions for that head. If notification is still needed, use the verified App to request review from `DanielGarcia-Carrillo`. If a review request is unavailable, leave one concise PR comment mentioning `@DanielGarcia-Carrillo` and naming what needs approval. For a material change, explain what changed since his last approval in the PR description or the fallback comment and wait for his renewed approval. Verify the request or comment on GitHub. An existing effective approval, outstanding request or relevant mention already covers that head. Let CI and other owners finish their work before prompting him.
3. Verify that the current build, required visual review and every required check passed for the exact head. Verify the current base, integration commit or merge-queue result when required. Pending, failed, stale, missing or bypassed evidence leaves the merge on hold.
4. Immediately before the merge, repeat the PR state, approval, base, head and check verification. Bind the merge to the exact verified head and use the repository’s protected merge or queue mechanism. If the head or relevant base moves, repeat verification.

### When an approval carries over

An approval covers the commit Daniel reviewed. It also covers later commits that only address explicit feedback he gave with that approval or after it on the same PR (Daniel, 2026-12-10): review comments, suggestions or a direct request. Don't ask him to approve again for those. The approval carries over when all of these hold:

- Every change since the approved commit traces to a specific item of his feedback, and nothing else changed. A merge or rebase onto the base counts only if it applied cleanly and left the PR's own diff unchanged (`git range-diff` shows no change beyond the feedback).
- Each change does what the feedback asked, in about the size the feedback implies. Applying his suggestion, renaming, rewording, fixing the line or test he pointed at, or the small knock-on edits they force (call sites, tests, docs) all qualify.
- The change doesn't alter architecture or design, a public interface, CLI/JSON contract, stored format or baseline key, a dependency, security or permissions, CI or deployment, or data handling.

He has to approve again when feedback that looked minor turned out to need any of those, or code changes far larger than the request suggested. It also applies when the change goes beyond the feedback, when anything else changed, or when you can't tell. Explain what changed since his approval, as in step 2.

When the approval carries over, record it on the PR before merging, in a comment that starts with these two lines so the PR queue can read it:

```markdown
**Approval carries over: `<approved short-sha>` → `<head short-sha>`** · <Claude Code|Codex>
<!-- approval-carryover:v1 approved=<full approved sha> head=<full head sha> -->
```

Below them, list each feedback item with the commit that addresses it, state that nothing else changed, and end with the agent footer. A new head needs a new record. Every other gate still applies at the new head: required checks, the independent review at the exact head, and explicit holds. An independent reviewer's CLEAN carries over under "When a CLEAN verdict carries over to a new head": a delta check is enough for small requested fixes.

Merge stacked PRs one at a time, starting with the lowest unmerged PR (the one closest to the target branch). If it is blocked, hold its descendants. After each merge, confirm the parent landed on the target branch, refresh the next PR’s base and head, and restack or retarget it if needed. Verify the resulting diff, approval and required checks for that PR before merging it.

Never self-approve, bypass review or CI, expand App permissions, change branch protection, enable auto-merge or use Daniel’s credentials.
