# Shared PR workflow

Use one branch per pull request and one independently reviewable outcome per pull request. A single outcome may cover several issues. Keep its implementation, tests, documentation and rollout wiring together when the same reviewer can assess them and they can be rolled back together.

Split work when it needs independent ownership, review, rollout, release or rollback. When either arrangement would work, weigh the cost of another review, private CI run and preview deployment. Reuse an open PR when the change fits its purpose and the owner agrees. Preserve active PRs and their review history when grouping future work.

Link each covered issue and describe its contribution. See "Linking issues" below for how. Follow the repository’s required checks, capture validation and review against the exact PR head, and retain its approval and publication rules.

In a Claude Code cloud session, the account a GitHub write (pull requests, comments, reviews, thread resolutions) goes out as depends on who owns the repository. In Daniel's repositories (owned by `DanielGarcia-Carrillo`, his forks included), make every write through `agent-github-relay` so it goes out as `dgc-agent[bot]`; plain `gh` writes go out as Daniel. There, never fall back to Daniel's account: in a repository without the `agent-github` workflow or its `DGC_AGENT_PRIVATE_KEY` secret, report the missing setup once as a to-do and hand Daniel what you would have posted. In every other repository, such as the upstream of one of his forks, write as Daniel with plain `gh`; the relay refuses those repositories, and an upstream write still waits for his go. See `actions/agent-github/README.md` in claude-improvements.

To show screenshots, visual diffs or recordings in a PR description, comment or review as the `dgc-agent` bot, use the `pr-images` skill (`~/.agents/skills/pr-images`); bots can't upload GitHub attachments.

## Tests a UI change ships with

These apply in every repository with a user interface, whatever its stack. A PR that is missing one is not ready for review (Daniel, 2026-12-14).

- **Every component has stories, one for each reasonable state.** A PR that adds a component adds its stories; a PR that changes a component updates them and adds a story for any state it creates. Cover the states the component can actually reach: the default, and whichever of these apply: empty, loading, error, long or overflowing content, disabled, and each variant its props select. A state it can't reach needs no story. A component that only wires a browser API, such as a service-worker update prompt, is tested in Playwright instead; keep it thin, and give anything it draws its own component with stories.
- **Playwright covers behavior that needs a real browser and app.** Write a Playwright test, not a story or unit test, when testing the behavior otherwise means mocking more than the one boundary under test: navigation and routing, persistence (storage, the service worker, offline), browser APIs, real network or API wiring, and flows that cross several components.
- **Every route has at least one Playwright test.** It loads the route and checks its main content. A PR that adds a route adds its test.
- **Visual tests in a private repository go through AVRT hosted reports.** Captures from stories and screens run through AVRT, and their comparison is published as a hosted report, not to another provider and not only as a local or Actions-artifact report. The setup is in AVRT's `actions/README.md`, "Optional protected R2 report pages".

Name the stories and Playwright tests a PR adds in its description. Where a rule doesn't apply, say why there in one line.

A verifier checks these on every PR that touches the interface. A missing story, a reachable state without one, a missing Playwright test these rules require (for a route, for browser behavior, or for a browser-API wiring component), behavior tested through excessive mocking instead of Playwright, or a private repository's visual comparison published anywhere but AVRT hosted reports is a **high**, blocking finding, unless the PR description gives a reason the verifier accepts.

## Linking issues

In public repositories the issues are GitHub issues, not Linear. A pull request references the issues it covers with `Refs #n` or `Part of #n`, plus one line on what it contributes. Never use GitHub closing keywords (`Fixes`, `Closes`, `Resolves` and their variants) in a PR body, title or commit message: a merge would close the issue without anyone checking it, and one PR often covers only part of an issue. Whether the issue is done is decided afterwards by an independent evaluator, following the shared issue-completion guide, `~/.agents/guides/issue-completion.md`.

## Judging the approach first

On a full verify, answer these before looking for bugs (Daniel, 2026-12-16):

1. Does this need to exist, and does it match its brief?
2. Would a library or a built-in option do it?
3. Is it in the right repository, and does it duplicate something?
4. What stops it going stale?
5. What does it cost at 10 times the load?
6. Is there a simpler version?

A failed answer is a **high**, blocking finding on the whole PR. Report it without waiting for the bug review, which may be wasted work if the approach changes. When every answer holds, say so in one line under **What I read**.

**When to stop.** After three verify rounds without a CLEAN verdict, or once the diff reaches twice the size budget agreed for the work, stop fixing. The work goes back to whoever owns direction (the PM where there is one, otherwise Daniel), who decides whether to shrink, split or close it.

## Risk tiers (optional)

A repository opts in by writing its own tier rules in its agent instructions. Without them, leave tiers out. The rules sort each change into one of two tiers:

- `low`: the change fits what the repository's rules call low risk.
- `daniel`: everything else, and anything unclear.

A verifier checks the tier against those rules. It may raise `low` to `daniel`, never lower it. It records the tier in its marker (see "Verifier evidence comments"). A marker counts only for its own head, so every later verify or delta check records the tier again, keeping it at `daniel` once raised.

**Tiers are only recorded for now.** Every PR still needs Daniel's approval, whatever its tier, until a repository's own rules say otherwise.

## Recording an independent review

Before relying on an independent review, verify that the reviewer posted evidence on the PR for the exact head. The reviewer owns the GitHub review or comment and records the full commit SHA, scope, concrete checks or source evidence, and findings with their severity and disposition. If there were zero findings, say so explicitly and describe what was examined. Distinguish reviewer-run checks from the implementer’s results. In private repositories, a session-based reviewer includes their own session ID. Omit internal session IDs from public PRs. For a review service such as CodeRabbit, link its completed, head-specific review. Link the reviewer’s PR record when citing the verdict for readiness or merge. Agent verifiers, Claude or Codex, write that record as a PR review with inline findings, in the format under “Verifier evidence comments” below.

### When a CLEAN verdict carries over to a new head

A CLEAN verdict is for one commit. It carries over to a later head without a new full verify in two cases (Daniel, 2026-12-10):

- **Pure rebase:** `git range-diff <verified-sha>...<head>` shows no change to the PR's own commits.
- **Small requested fixes:** every change since the verified commit is a small fix that someone explicitly asked for on that PR. That covers Daniel's feedback, and a reviewer's nonblocking (medium, low or nit) suggestions. Each fix must be about the size the request implies, typically a few dozen lines, plus the call sites, tests and docs it forces. Nothing else may have changed. The exclusions in "When an approval carries over" apply here as well: no change to architecture or design, a public interface or contract, a stored format or baseline key, a dependency, security or permissions, CI or deployment, or data handling.

For small requested fixes, a delta check replaces the full verify. An agent other than the fixes' author reviews only the diff from the verified commit to the head (`git diff <verified-sha> <head>`). That's the orchestrator or the original verifier; in a session with no orchestrator, a fresh session reviewing only the delta. The delta check confirms each change matches its request and nothing else changed. It also confirms the required local checks pass at the new head. It then posts its record in the verifier comment format below with `scope=delta`, at the new head. The reviewer line names the CLEAN it carries over from, and **What I read** maps each request to its commit. The verdict is CLEAN, or FINDINGS with the reason the carry-over fails.

A pure rebase gets the same record. Whoever checks the range-diff posts it at the new head with `scope=delta`, and names the range-diff as what it reviewed, so the PR queue sees a verdict for that head.

A fix for a blocking (critical or high) finding still needs that verifier, or a fresh one, to confirm the fix. The re-verify can be limited to the finding and the delta unless the fix grew beyond it. Anything larger, unrequested, or unclear gets a full verify at the new head.

## Verifier evidence comments

Every agent verifier, Claude or Codex, records its review in this format. It goes once on the PR, as a GitHub review whose findings are inline comments, and once as a shorter verdict on the Linear issue, when the work has one. Post both through the `dgc-agent` app. Orchestrators and the PR queue read the first two lines of the review body, so keep them exactly as specified. Everything else is for people. They should be able to read the verdict and every finding without expanding anything, and to settle each finding by resolving its thread in GitHub's UI.

### PR review

Submit one review per verify, through `POST /repos/<owner>/<repo>/pulls/<n>/reviews`, with:

- `commit_id`: the full head SHA you reviewed;
- `event`: `COMMENT`, never `APPROVE` or `REQUEST_CHANGES`, so that a bot's review never looks like an approval gate;
- `body`: the record below;
- `comments`: one inline comment for each new finding on a line the PR changed.

````markdown
**Verify <short-sha>: <CLEAN|FINDINGS>** · <Claude Code|Codex> verifier
<!-- verify:v1 verdict=<CLEAN|FINDINGS> head=<full head sha> base=<full merge-base sha> blocking=<n> nonblocking=<n> outstanding=<n> scope=<full|delta> reviewer=<claude-code|codex> session=<session id, or - on public repos> waiting_on=<comma-separated gates, or none> -->
**<n> outstanding blocking comments**
<n> nonblocking (<n> medium, <n> low, <n> nit)
Earlier comments: <none outstanding | n outstanding, k of them blocking>

**Action items to merge:** <nothing this verifier can see, or the list below>
- <gate>: <its state, about 10 words>

<agent> (<model>), fresh context · <full PR, n commits, n files | delta since CLEAN `<short>`, n commits> · `<branch>` at `<short head>` vs `<base branch>` (merge base `<short>`) · session `<id>`
**Focus:** <the orchestrator's question> → <one-sentence answer>.

### Findings

Reply in each finding's thread below. Only the verifier or Daniel settles a blocking one.

1. **[<severity>] [blocking]** `<path>:<line>`: <what is wrong, one sentence>.
2. **[<severity>] [nonblocking]** `<path>:<line>`: <one sentence> ([open since `<short>`](<thread link>)).
3. **[<severity>] [nonblocking]** `<path or PR body>`: <one sentence>. Not on a changed line, so details below.

<details><summary>Details for finding 3</summary>

3. **Fails when:** <concrete scenario>. **Fix:** <suggested fix, or the disposition>.

</details>

### Earlier comments

**Outstanding: <none | n>.** Unresolved threads: <none | n, as links: [finding 2](<link>), [CodeRabbit: <short title>](<link>)>.

| From | Comment | Status |
|---|---|---|
| Daniel, review | "<short quote>" | **Answered**: <how> |
| verify `<short>`, finding 3 | [medium] <short title> | **Deferred**: <task link> |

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

Each inline comment:

````markdown
**[<severity>] [blocking|nonblocking]** <what is wrong, one sentence>.
<!-- verify-finding:v1 head=<full head sha> n=<n> severity=<severity> blocking=<true|false> reviewer=<claude-code|codex> session=<session id, or - on public repos> -->

**Fails when:** <concrete scenario>.
**Fix:** <suggested fix>. <For a small change to the commented lines, add a ```suggestion block so it can be applied from the UI.>

<sub><Claude Code|Codex> verifier · verify `<short-sha>`, finding <n> · session `<id>`</sub>
🤖 Generated with [Claude Code](https://claude.com/claude-code)
````

Give each inline comment `path`, `line` and `side: RIGHT` (`side: LEFT` for a deleted line), plus `start_line` for a range. A finding in a changed file but outside its diff gets a file-level thread instead: after submitting the review, `POST /repos/<owner>/<repo>/pulls/<n>/comments` with `subject_type: file` and the same comment format. GitHub rejects the whole review if any comment's line isn't part of the diff. If that happens, make that finding a file-level thread and submit again.

**Where a finding goes.** One finding gets one thread, however many places it shows up.

- **Several sites:** one inline comment on the site that best shows the problem, or on its root cause if there is one. It lists the other sites as `path:line`, and the body line ends "(n sites)". Settling that thread settles every site.
- **Caused by a changed line, but surfacing in unchanged code** (for example a dependency bump that breaks a caller): anchor it on the changed line that causes it, and name where it surfaces.
- **A generated file** (a bundle, minified or vendored code, a snapshot, a generated client): never a line comment on it, since a minified line is unreadable and GitHub often hides generated diffs. Anchor on the changed line of the source, manifest or generator input it comes from, saying which output it affects. When nothing in the source changed, or the problem is the output itself (a bundle that grew, a leaked secret), use a file-level thread on the generated file. Lockfiles list one entry per line, so a line comment there is fine, though the manifest line is better when it explains the change.
- **A whole file:** a file-level thread.
- **The whole PR** (the approach, a missing piece, the scope): the body, settled through the record. If it mostly concerns one file, also open a file-level thread there so it can be resolved in the UI.

**The first two lines are the contract.**

- Line 1 is the verdict, unchanged from earlier verdicts so existing greps keep working: `**Verify <short-sha>: CLEAN**` or `**Verify <short-sha>: FINDINGS**`, then ` · ` and the reviewer label. Use the first 8 characters of the head SHA. CLEAN means no unresolved blocking findings, whether new or outstanding from an earlier verify; otherwise FINDINGS.
- Line 2 is the machine marker, an HTML comment that GitHub doesn't render: `<!-- verify:v1 ` and then `key=value` pairs in the order shown, separated by single spaces, with no spaces inside a value, ending ` -->`. SHAs are full 40-character SHAs. `outstanding` counts earlier blocking findings that are still unresolved; the visible "Earlier comments" line counts every open earlier item and says how many of them are blocking. A parser should read line 2 when it is there and fall back to line 1 for older verdicts:

  ```text
  ^\*\*Verify ([0-9a-f]{7,40}): (CLEAN|FINDINGS)\*\*
  ^<!-- verify:v1 ([^>\n]*)-->$
  ```

  Then trim the captured text and split it on spaces into pairs matching `^([a-z_]+)=(\S+)$`. Checking the pairs in code rather than with a repeated group keeps the match linear.

  In a repository with risk tiers, add `tier=<low|daniel>` as the last pair, after `waiting_on`. It is optional: a marker without it stays valid, and a parser treats a value it doesn't know as no tier.

- Lines 3 to 5 are the counts, one per line, for people. The first counts unresolved blocking findings, new or outstanding from an earlier verify.
- After a blank line, so it stands apart from the counts, **Action items to merge** lists every gate still open at this head, whoever owns it, one list item per gate:
  - this review's blocking findings, and outstanding earlier comments;
  - Daniel's approval or re-approval (say whether a change since his approval looks material);
  - the PM's ADR approval;
  - required CI that is pending, failing or not yet run (a draft skips some jobs);
  - a merge conflict, an unmerged stacked parent, or an explicit hold.

  Check them at posting time (`gh pr view <n> --json reviewDecision,reviews,mergeable,statusCheckRollup`, `gt parent`). Give each one's state in a few words, such as "CI: 2 of 9 required checks pending". Write "nothing this verifier can see" on that line only when none is open. The marker's `waiting_on` names the same gates from this fixed list: `findings`, `comments`, `daniel-approval`, `adr-approval`, `ci`, `conflict`, `parent`, `hold`, or `none`.

**Length.** In the review body, the rendered text outside the `<details>` blocks stays under about 25 lines and 2,000 characters, however many findings there are. The hidden marker and link URLs don't count. Nobody should have to scroll past a review to reach the next comment. When the visible part runs over, shorten the sentences or move the text into a `<details>` block; never drop a finding or a gate to make it fit. Keep each inline comment under about 8 lines.

**Sections.** Keep the order. Omit a section that would be empty, except Findings ("None." when there are none) and Earlier comments on a re-verify. Omit **Focus** when there was none.

- **Reviewer line:** one line for agent, model, scope, branch and base. Leave the account of what each commit changed for **What I read**.
- **Findings:** use the severity policy and its `[severity] [blocking|nonblocking] path:line` format. In the body, every finding is one sentence of about 30 words at most; the reasoning lives in its inline comment. A finding with no thread (see "Where a finding goes") has its **Fails when** and **Fix** in the details block under the list. **Fails when** and **Fix** are required for critical, high and medium findings, wherever they go.
- **Earlier comments:** the **Outstanding** line counts what is still open. It links every unresolved review thread, the verifier's own and other reviewers' (CodeRabbit, Copilot, Daniel's line comments). The table holds only items that have no thread: Daniel's review summaries, PR comments, findings outside every changed file, and findings from before this format. Give each row one of:
  - **Fixed**, with the commit, once a verifier confirmed it;
  - **Deferred**, with a link to the task created for it;
  - **Accepted as is** or **Rebutted**, with the reason that's justified;
  - **Answered**, saying how;
  - **Outstanding**, saying who owes what.

  Settled threads aren't listed: a resolved thread is the record.
- **Input that shaped this review:** decisions that came from outside the PR thread, such as a Linear comment, a chat with Daniel or another agent's handoff, with where they came from. Collapsed, with the gist in its summary.
- **Evidence:** goes in the `<details>` blocks, with the gist in each summary line so it says something while collapsed. Keep what this verifier ran apart from what the implementer reported. Never present an implementer's result as your own, and say what you didn't run.

**Threads.** A finding's thread is where it is settled.

- **Implementer:** replies in the thread with the disposition: "Fixed in `<sha>`", "Deferred: <task link>", or "Rebutted: <reason>".
  - It may resolve a nonblocking thread once that reply is there.
  - It never resolves a blocking thread.
- **Re-verify:** goes through the earlier verifier threads.
  - For a fix it confirmed, or a disposition it accepts, it replies with a short note ("Confirmed at `<head>`") and resolves the thread.
  - For a finding still open, it replies "Still open at `<head>`" and lists the finding with "(open since `<short>`)" linking to its thread.
  - It never opens a second thread for the same finding.
- **Daniel** can resolve any thread in the UI.
- **Agents** resolve threads with GraphQL `resolveReviewThread`. They read them with GraphQL `reviewThreads { isResolved resolvedBy { login } isOutdated path line comments }`, or with REST `GET /repos/<owner>/<repo>/pulls/<n>/comments`. The per-review endpoint (`…/reviews/<id>/comments`) returns `line: null`, so a re-verify can't match its threads from it.
- A blocking finding counts as resolved only when Daniel resolved its thread, or the thread holds the verifier's "Confirmed at `<head>`" reply. Agents all resolve as `dgc-agent[bot]`, so who resolved a thread can't tell them apart.
- A blocking finding with no thread is settled in the record instead. A later verify or delta check by the verifier marks it **Fixed** or **Rebutted** in its Earlier comments table, or Daniel accepts it in a PR comment.

**Superseded records.** Each verifier has one current review on a PR. After submitting a new review, the verifier hides the earlier verify reviews and verify comments on that PR that it supersedes: those for an older head, or for the same head from the same `reviewer` and `session`. Agents share one identity, so never hide another verifier's review at the current head; a PR with two verifiers keeps one current review from each. Hide them as outdated through GraphQL `minimizeComment` (`classifier: OUTDATED`; it accepts reviews as well as comments), using the `dgc-agent` app. Their text stays and the API still returns them, so the PR queue and the history are unaffected. Their inline threads stay too, and are settled one by one as above. Never hide anything a person or another bot wrote, and never edit an earlier record.

**Public repositories:** write `session=-` in both markers, and leave the session out of the reviewer line and the `<sub>` provenance lines. Leave out Linear keys and the names of private projects (see the global rules). On private repositories, include the session ID: the Claude desktop app's `local_…` session ID when the session runs there, since it links to the session; otherwise the CLI's session ID, or Codex's.

**Provenance.** Every inline comment and every verifier reply in a thread says who wrote it, because all agents post as `dgc-agent[bot]`. Use the `<sub>` line: persona, the verify and finding it belongs to, and the session. On public repositories leave out the session there too. An inline comment also carries the hidden `verify-finding:v1` marker, so a re-verify can find its own threads and tell them from an implementer's. A verifier's reply looks like this:

```markdown
Confirmed at `<head>`: <what was checked, one sentence>.

<sub><Claude Code|Codex> verifier · re-verify `<short-sha>` of finding <n> · session `<id>`</sub>
🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

A blocking thread counts as settled by the verifier only when its "Confirmed at" reply carries this provenance line.

**Footer:** end the review body, each inline comment and each reply with the agent's line: `🤖 Generated with [Claude Code](https://claude.com/claude-code)` or `🤖 Generated with [Codex](https://openai.com/codex)`.

### Linear verdict

Linear doesn't render `<details>` or hidden comments, so the verdict there is short and links to the PR review for the evidence:

````markdown
**Verify <short-sha>: <CLEAN|FINDINGS>** · <Claude Code|Codex> verifier
**<n> outstanding blocking comments**
<n> nonblocking
Earlier comments: <none outstanding | n outstanding>

**Action items to merge:** <nothing this verifier can see, or the list below>
- <gate>: <its state>

Head `<full head sha>` on `<branch>`, merge base `<short>`. Session `<id>`. Evidence: <PR review permalink>.

Findings:
1. **[<severity>] [blocking|nonblocking]** `<path>:<line>`: <one line>.

Outstanding: <none | the open threads and rows from Earlier comments, each with its link, task or reason>.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
````

When there is no PR yet, post the full template on Linear instead and leave out the `<details>` tags and the marker. Put each finding's **Fails when** and **Fix** under it, since there are no threads.

## Opening a PR as a draft or ready for review

Whether an agent may push or open a PR at all still follows the repository's rules. Once it may, this decides the PR's starting state (Daniel, 2026-12-10):

- **Public repository Daniel owns:** open it ready for review once the local verify passes. Its CI costs nothing, so there's no reason to hold it back.
- **Private repository:** open it as a draft, because marking it ready starts paid CI. Open it ready for review only when a fresh-context review is already CLEAN at the head being pushed, or when the change is a small documentation or configuration fix.
- **Someone else's public repository:** a draft on Daniel's fork first, following the `upstream-pr` skill. That draft is where the change is checked before the upstream sees it.

With `gh pr create`, pass `--draft` or leave it out. With Graphite, `gt submit --draft` or `gt submit --publish`. `gt submit` acts as the `dgc-agent` bot, like `gh`. It also pushes every downstack branch, so use it only when you own the whole downstack; otherwise push your own branch with `git push` and open the PR with `gh`.

## Moving a draft PR to ready for review

For PRs you manage, the agent responsible for readiness (the orchestrator in a coordinated project) may mark an open draft **ready for review** without asking Daniel again when **either** of these conditions holds:

- **Daniel approved the draft.** Verify that Daniel personally submitted an effective GitHub approval while the PR was a draft and that it covers the change being promoted. Agent-attributed activity under his login does not count. This route does not require a second independent review to start PR builds.
- **An independent reviewer reviewed the change.** A separate reviewer session or a completed CodeRabbit review qualifies. Fix every critical or high finding and verify the fixes on the current PR head. For each medium, low or nit, record how it was addressed or link the discussion and its disposition. A skipped review or a review request alone does not qualify.

Before changing the status, confirm the live PR is still a draft, the evidence applies to its current head, the required local checks passed, and there is no explicit hold on making it ready. Use the authorized GitHub identity to mark it ready once so the normal PR builds start. Record which route qualified. Readiness alone grants no approval to merge, release or deploy; those gates still apply.

## Merging after Daniel’s GitHub approval

In Daniel’s repositories, the agent responsible for merging uses the verified `dgc-agent[bot]` GitHub App to merge an open, non-draft, App-authored PR as soon as Daniel’s effective GitHub approval covers the change and the gates below pass. His approval is the go-ahead to merge. Verify the repository owner, PR author and App identity. Repository rules, role restrictions, required independent reviews, design approvals and explicit holds still apply.

1. Verify Daniel’s GitHub account and his effective, undismissed approval. Identify the exact commit he reviewed. A review written by an agent through his account does not qualify. Compare the reviewed commit and base with what would ship now, including the effects of base updates. Decide whether the approval still covers it under "When an approval carries over" below. If the approval, its coverage, or CI evidence cannot be established, hold the merge.
2. When Daniel’s approval or re-approval is the only remaining gate, request his review on GitHub immediately. Use the verified App to add `DanielGarcia-Carrillo` as a requested reviewer (`POST /repos/<owner>/<repo>/pulls/<n>/requested_reviewers`). Telling him in chat, a PR comment or the description doesn't replace the request, because his review queue only lists PRs that request him. Re-request explicitly in each of these cases, since GitHub doesn't do it for you:
   - **A push after his approval**, including a rebase or a merge from the base. His approval stays on the older commit. Once the new head passes the other gates and the approval doesn't carry over (see "When an approval carries over" below), request him again.
   - **A review from him that doesn't approve.** A `COMMENTED` or `CHANGES_REQUESTED` review removes him from the requested reviewers. Once every comment in it is answered (fixed, rebutted, or moved to a linked follow-up) and the head passes the other gates, request him again, even if nothing was pushed.

   Before requesting, check the live head, his effective reviews and the outstanding requests. Only an effective approval that covers the head, or a request still outstanding since the head was pushed, means no new request is needed; a mention or comment doesn't. For a material change, explain what changed since his last approval in a PR comment (or the description, if it doesn't become the commit message), and wait for his renewed approval. If the App can't request him, leave one concise PR comment mentioning `@DanielGarcia-Carrillo` that names the head and what needs approval. Verify on GitHub that he is listed as a requested reviewer for the current head. Let CI and other owners finish their work before requesting him.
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
