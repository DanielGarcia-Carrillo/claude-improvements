# Completing tracked issues

This covers every tracked issue: Linear issues and GitHub issues alike. A merged pull request never completes an issue by itself, because one PR may cover only part of it. Before moving a tracked issue to Done (or closing a GitHub issue), have an evaluator who did not implement the work assess it independently. This also applies when reconciling work that has already shipped.

Read the issue's current acceptance criteria, decisions and required child tasks. Check each deliverable against its shipping commit or delivered artifact and the applicable reviews, tests and merged-main validation. For a parent issue, verify the required children and any acceptance criteria belonging to the parent itself.

If the evidence establishes completion, the evaluator records a concise verdict on the issue with links to the shipping and validation evidence, sets the issue to Done, and verifies the resulting status. Daniel authorizes that transition without another confirmation, and does not need to be present for it.

If a requirement is unfinished or the evidence is insufficient, keep the issue open. Identify the specific remaining work or verification and ask the owner to address it. When a separate follow-up would be appropriate, describe its scope and ask for that follow-up. Record any accepted deferral and its tracking link.

## GitHub issues

Work in a public repository is tracked in that repository's GitHub issues, never in Linear. If a public repository has work with no issue, file one there before the PR references it.

The evaluator is a Terra- or Sonnet-class model at medium reasoning effort. That is enough for checking evidence against acceptance points, and it keeps the check cheap enough to run after every merge. Escalate to a stronger model only when the acceptance points are ambiguous or the evidence conflicts.

Pull requests reference issues without closing them; see "Linking issues" in the shared PR workflow. The agent that merges a linked PR requests this assessment from an evaluator who did not implement the work, once the last PR it knows of for the issue has merged, or when a PR expects more to follow and the issue should be re-checked. A periodic sweep of open issues that have merged PRs referencing them catches any that were missed.

The evaluator fetches `origin/main` and reads the issue's body, acceptance points and every comment added since it was filed. Work that exists only in an open or draft PR, a branch or a local checkout does not count. Public repositories get no Linear keys or private project names in the comment.

If the evidence establishes completion, the evaluator closes the issue as completed, without waiting for Daniel, with a comment naming the merged PRs, the commits on the default branch and the checks they ran. If anything is unfinished, the issue stays open: the comment, or the report to the owner, lists what remains and the PRs that are expected to cover it.
