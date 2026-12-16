# pr-queue

A local dashboard of your open pull requests: which ones need you, which still need any
review, and which are waiting on agents. Each list is ranked by the priority of the linked
issue, then by age, and every column can be re-sorted. A graph tab draws how issues, PRs,
stacks and agent sessions connect.

It is meant for people who have coding agents opening PRs across many repositories. GitHub's
review inbox only lists PRs that request your review, and it can't tell a stale approval or a
stale verifier verdict from a current one.

## Run it

```bash
node tools/pr-queue/pr-queue.mjs            # http://127.0.0.1:4747
node tools/pr-queue/pr-queue.mjs dump       # one fetch, printed as a summary
```

The server listens on 127.0.0.1 only. It refreshes every 5 minutes while a page is open and
exits after 2 hours without requests. Node 26 and `gh` are the only requirements; there are
no npm dependencies.

### Keep it running (macOS)

```bash
node tools/pr-queue/pr-queue.mjs install
```

`install` copies the app to `~/.local/share/pr-queue/app` and loads a LaunchAgent
(`~/Library/LaunchAgents/local.pr-queue.plist`). It starts at login, restarts if it stops,
and doesn't exit when idle; with no page open it doesn't refresh. It runs from the copy, so a
checkout or worktree can go away. Run `install` again after pulling changes or upgrading
Node, since the agent runs the Node binary that ran `install`. The log is
`~/.local/state/pr-queue/server.log`. `install --port=N` and the `PR_QUEUE_CONFIG` and
`PR_QUEUE_STATE` overrides carry over to the service. `uninstall` unloads the agent and
deletes the copy; it doesn't need a valid configuration.

## Configure

The configuration lives in `~/.config/pr-queue/config.json`, outside the repository:

```json
{
  "githubLogin": "your-login",
  "ghEnv": { "AGENT_GITHUB_APP": "your-app" },
  "linearTeams": ["ABC"],
  "ignoreChecks": ["your-login/some-fork:cla-check / cla-assistant"]
}
```

[`lib/config.mjs`](lib/config.mjs) documents every field and its default. Snapshots and
snoozes are kept in `~/.local/state/pr-queue/`, readable only by you.

- **GitHub:** every read goes through `gh api graphql` (`ghPath`, default `~/.local/bin/gh`,
  with `ghEnv` added to its environment). It searches open PRs in your repositories and PRs
  you authored. Nothing writes to GitHub.
- **Linear (optional):** store a read-only personal API key in the keychain:
  ```bash
  security add-generic-password -s LINEAR_API_KEY_READONLY -a LINEAR_API_KEY_READONLY -w
  ```
  Without it, the dashboard still runs; Linear priorities show as "—" and a notice says why.
- **GitHub issues:** repositories that track work in GitHub issues are ranked by the issue's
  priority labels (`P0`–`P4`, `priority: high`, `urgent` and so on, or `priorityLabels`) or a
  "Priority" field in a GitHub project.

## How a PR is sorted

A PR lands in the first bucket that matches:

1. **Needs you:**
   - your review is requested and you haven't approved the current head; or
   - your approval is on an older commit and the PR is ready again, with no carry-over
     record for the current head (below); or
   - it's under your own account, isn't a draft, and has been reviewed at its head, so it
     needs your go.

   Not while your own comment is the newest thing on the PR: a comment or review from you
   with no agent reply or new commit after it moves the PR to "Needs fixes" until an agent
   answers (approving asks nothing, so it doesn't count). Agent replies are comments from the PR's bot author, from a login in
   `agentLogins`, or from your account carrying the agent footer, a model `Co-Authored-By:`
   trailer or a verifier header. Older agent posts from your account have no footer, so text
   that reads like a report (it cites a commit, or runs past 400 characters with Markdown
   structure, quoted lines aside) counts as an agent's too. On someone else's repository the
   reply is a maintainer's, so the PR waits instead.

   **Snooze** hides a PR until it gets a new commit.

2. **Needs fixes (agents):** a verifier found issues at the head or a blocking verifier thread
   isn't settled, CI fails (drafts excluded), it has a merge conflict, you requested changes, or your comment has no agent reply yet.
3. **Needs agent review:** no independent review at the head. This is never your review: an
   independent review is a verifier verdict naming the head commit, or a CodeRabbit or
   Copilot review of it.
4. **Stalled:** you approved the head commit, an independent review of it is clean, CI has
   finished without failures (or there is none), there's no conflict and no one owes a
   reply. No one else's standing review requests changes, and the
   verifier's marker names no hold (`hold`, `parent`, `adr-approval` and the like). Yet
   the PR isn't merged, or is still a draft. Nothing the queue can see explains
   the stop, so the page shows it second, under "Needs you", with how long the PR has had no
   new commit, comment or review. Snooze hides it until the next commit.
5. **Waiting:** everything else, such as CI running or your review not requested yet.

**What counts as a verifier verdict:** a line that starts with `**Verify <sha>: CLEAN**` or
`**Verify <sha>: FINDINGS**`, or the same as a heading. An optional `· <label>` names the
verifier. It counts from a PR comment, a PR review, or a comment on a linked Linear issue.
A PR review or comment hidden as outdated doesn't count: verifiers hide the verdicts their
newer one supersedes.
When the next line is a hidden `<!-- verify:v1 key=value … -->` marker (the shared PR guide's
verifier evidence format), its full `head` sha decides whether the verdict names the head, and
the review column shows its blocking, nonblocking and outstanding counts and the gates left
before merge (`waiting_on`). A delta check (`scope=delta`) at the new head counts like any
other verdict and is labeled "delta check". Verdicts without a marker, or with a malformed one
or one that disagrees with its verdict line, count as before, with no counts shown.

**Risk tier:** in repositories that use risk tiers, the marker ends with `tier=low` or
`tier=daniel`, and the review column shows it as a badge ("tier: low"). When verdicts at the
head disagree, `daniel` wins, since a verifier may raise a tier but never lower it. The badge
is information only: it never changes a PR's section or rank. A marker without a tier, or with
a value pr-queue doesn't know, shows no badge and otherwise counts as usual.

**Verifier threads:** a verifier's inline findings carry a hidden `verify-finding:v1` marker.
The review column counts them from the PR's review threads: blocking findings still open,
blocking findings settled in their thread, and nonblocking findings still open. A blocking
finding is settled when you resolved its thread, or when the verifier (the PR's bot author or a
login in `agentLogins`) replied "Confirmed at" with its `<sub>` provenance line. A thread an
agent resolved without that reply stays open, since all agents resolve as the same bot. A
blocking finding that isn't settled keeps the PR in "Needs fixes", even when the verdict at the
head is CLEAN. The verdict itself still comes from the verify reviews at the head, where any
CLEAN wins over FINDINGS. pr-queue reads every review thread, paging back when a PR has more
than 50, and each thread's root comment with its newest 10 replies. It fetches older replies
only for a blocking finding they could still settle: one that isn't resolved and has no
"Confirmed at" among its newest replies.

**Approval carry-over:** when your approval covers a later head because the new commits only
address your feedback, an agent records it in a PR comment that starts with
`**Approval carries over: `<approved>`→`<head>`**` and, on the next line,
`<!-- approval-carryover:v1 approved=<full sha> head=<full sha> -->`. If `head` is the PR's
head and `approved` is the commit of your latest approval, the PR counts as approved at head:
no "re-approve" reason and no "approval stale" badge, but an "approval carried over" badge.
The record counts only from the PR's bot author, a login in `agentLogins`, or your account
with the agent footer or a model `Co-Authored-By:` trailer. A record for an older head counts
for nothing.

**How a PR links to issues:**

- Linear: keys of the configured teams in the title or body, plus attachments on those teams'
  open issues that point at the PR. Verdicts count from both kinds of link.
- GitHub: `#12`, `owner/repo#12` and issue URLs in repositories of `refOwners`.

**Rank:** Urgent, High, Medium, Low, linked without a priority, then no linked issue. Within a
rank, the oldest PR comes first.

**Inherited priority:** a PR ranks at least as high as the work waiting on it. Waiting work is
anything downstream of the PR, followed transitively:

- PRs stacked on it;
- open issues that its linked issues block (Linear "blocks" relations);
- the PRs that implement those issues, and whatever they block in turn.

The priority cell shows where an inherited priority comes from ("↑ via …", with the full chain
on hover and in the graph's details panel). The **Blocks** column lists what the PR directly
holds up. Parent and sub-issues, "related" links and plain mentions don't pass priority on.
The **Inherit priority** toggle switches back to each PR's own priority.

## Milestones

The Milestones tab groups every open issue by project and milestone. That covers Linear issues
of the configured teams, and GitHub issues that open PRs link to, grouped by repository and
GitHub milestone.

- **Each group's header:** its due date, how many tasks are started, how many have no
  priority, and how many linked PRs need you.
- **Each task:** its open PRs, colored by queue section.
- **Groups with no milestone** start collapsed.
- **Filters:** "Only tasks with open PRs" and "Backlog and triage" narrow the list. The
  milestone filter picks tasks by their own milestone, and search matches a task's key and
  title.
- **Repo, author and drafts filters** apply through a task's open PRs. A task shows only the PRs
  that pass them, and is hidden when it has open PRs and none pass. A task with no open PRs
  shows only while the repo and author filters are unrestricted.

The **Milestones** filter at the top works in every tab: a PR passes when one of its linked
issues is in a chosen milestone (or, for "No milestone", when none is). It offers every
milestone of an open task or of an issue a PR links to, even a completed one; its counts are
open tasks only. In the queue, each linked issue shows its milestone as a ◆ pill.

## The graph

The graph has three lanes: issues on the left, agent sessions on the right, and pull requests
in the middle. Each stack is drawn as a tower, with a stack's PRs one under another and
branches indented. The towers are packed into columns and grouped into bands by queue section.
Issues and sessions sit level with the PRs they connect to.

| Edges                                      | Source                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------- |
| Issue to PR                                | The links above                                                                       |
| Stacks                                     | A PR whose base branch is another open PR's head branch                               |
| PR mentions                                | References to other open PRs                                                          |
| Issue parents, blocking and related issues | Linear                                                                                |
| Sessions to PRs                            | The Claude desktop app's session records, pr-watch subscriptions, and verifier labels |
| Spawned and forked sessions                | The desktop app's session records                                                     |

The session stores are other programs' internal files. They are read best-effort, and a
format change only empties that part of the graph.

## Test

```bash
mise run pr-queue:check
```

That runs oxlint and `oxfmt --check` with this folder's `.oxlintrc.json` and
`.oxfmtrc.json` (the rules mods/new-project uses), then the tests under Node's
built-in coverage: it fails below 90% of lines, or 85% of branches or
functions. `mise run verify` includes it, and the pre-commit hook formats and
lints staged files here. `mise exec -- oxfmt` (run in this folder) rewrites
files to the house format.

The tests use synthetic data and fakes for `gh`, Linear and the network. The
LaunchAgent calls in `lib/install.mjs` change the login session, so the tests
leave them alone and cover only the plist it writes.
