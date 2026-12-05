# Shared PR workflow

Use one branch per pull request and one independently reviewable outcome per pull request. A single outcome may cover several issues. Keep its implementation, tests, documentation and rollout wiring together when the same reviewer can assess them and they can be rolled back together.

Split work when it needs independent ownership, review, rollout, release or rollback. When either arrangement would work, weigh the cost of another review, private CI run and preview deployment. Reuse an open PR when the change fits its purpose and the owner agrees. Preserve active PRs and their review history when grouping future work.

Link each covered issue and describe its contribution. Follow the repository’s required checks, capture validation and review against the exact PR head, and retain its approval and publication rules.

## Recording an independent review

Before relying on an independent review, verify that the reviewer posted evidence on the PR for the exact head. The reviewer owns the GitHub review or comment and records the full commit SHA, scope, concrete checks or source evidence, and findings with their severity and disposition. If there were zero findings, say so explicitly and describe what was examined. Distinguish reviewer-run checks from the implementer’s results. In private repositories, a session-based reviewer includes their own session ID. Omit internal session IDs from public PRs. For a review service such as CodeRabbit, link its completed, head-specific review. Link the reviewer’s PR record when citing the verdict for readiness or merge.

## Moving a draft PR to ready for review

For PRs you manage, the agent responsible for readiness (the orchestrator in a coordinated project) may mark an open draft **ready for review** without asking Daniel again when **either** of these conditions holds:

- **Daniel approved the draft.** Verify that Daniel personally submitted an effective GitHub approval while the PR was a draft and that it covers the change being promoted. Agent-attributed activity under his login does not count. This route does not require a second independent review to start PR builds.
- **An independent reviewer reviewed the change.** A separate reviewer session or a completed CodeRabbit review qualifies. Fix every critical or high finding and verify the fixes on the current PR head. For each medium, low or nit, record how it was addressed or link the discussion and its disposition. A skipped review or a review request alone does not qualify.

Before changing the status, confirm the live PR is still a draft, the evidence applies to its current head, the required local checks passed, and there is no explicit hold on making it ready. Use the authorized GitHub identity to mark it ready once so the normal PR builds start. Record which route qualified. Readiness alone grants no approval to merge, release or deploy; those gates still apply.

## Merging after Daniel’s GitHub approval

In Daniel’s repositories, an agent whose role permits merging may merge an open, non-draft PR authored by the verified `dgc-agent[bot]` account through the App’s existing authorized access after Daniel personally approves it on GitHub. Verify the repository owner, PR author and App identity. Repository rules, role restrictions, required independent reviews, design approvals and explicit holds still apply.

1. Verify Daniel’s GitHub account and his effective, undismissed approval. Identify the exact commit he reviewed. A review written by an agent through his account does not qualify. Compare the reviewed commit and base with what would ship now, including the effects of base updates. If the approval, equivalent change, or CI evidence cannot be established, hold the merge.
2. If the change since approval is material, request Daniel’s GitHub re-review. Mention his verified login in a concise PR comment explaining what changed. Check for an existing request for that approval and current head first. Wait for his renewed approval.
3. Verify that the current build and every required check passed for the exact head. Verify the current base, integration commit or merge-queue result when required. Pending, failed, stale, missing or bypassed evidence leaves the merge on hold.
4. Immediately before the merge, repeat the PR state, approval, base, head and check verification. Bind the merge to the exact verified head and use the repository’s protected merge or queue mechanism. If the head or relevant base moves, repeat verification.

Merge stacked PRs one at a time, starting with the lowest unmerged PR (the one closest to the target branch). If it is blocked, hold its descendants. After each merge, confirm the parent landed on the target branch, refresh the next PR’s base and head, and restack or retarget it if needed. Verify the resulting diff, approval and required checks for that PR before merging it.

Never self-approve, bypass review or CI, expand App permissions, change branch protection, enable auto-merge or use Daniel’s credentials.
