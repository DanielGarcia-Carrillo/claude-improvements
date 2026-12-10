# Sources behind the pr-descriptions skill

Researched on 2026-12-10 across ten source clusters: Gerrit and Google, email-patch projects, Phabricator and Mozilla, GitLab and Forgejo, large OSS templates, empirical studies, company guides, non-US sources, AI-contribution policies, and stacked or evolving changes. Each cluster's key claims were spot-checked against the source. Where outside practice conflicts with Daniel's rules, his rules win; those points are marked **House rule**. Choices this skill makes on its own are marked **Skill choice**.

## Why over what

- The diff shows the what; reviewers can't recover the motivation, the rejected alternatives or the shortcomings. Google eng-practices, [Writing good CL descriptions](https://google.github.io/eng-practices/review/developer/cl-descriptions.html); [Phabricator, Writing reviewable code](https://secure.phabricator.com/book/phabflavor/article/writing_reviewable_code/); Tao et al., FSE 2012, [How do software engineers understand code changes?](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/07/howdosoftwareengineersunderstandcodechanges_fse2012.pdf) (rationale is the top information need); [Monzo](https://monzo.com/blog/2021/09/30/documenting-pull-requests-is-as-important-as-writing-good-code).
- Summarize rather than link: links rot, sit behind access controls, or are down when needed. [Git SubmittingPatches](https://git-scm.com/docs/SubmittingPatches); [Wikimedia commit message guidelines](https://www.mediawiki.org/wiki/Gerrit/Commit_message_guidelines); [shokai (Japan)](https://scrapbox.io/shokai/%E3%81%AA%E3%81%9Cpull_request%E6%A6%82%E8%A6%81%E6%AC%84%E3%82%92%E4%B8%81%E5%AF%A7%E3%81%AB%E6%9B%B8%E3%81%84%E3%81%A6%E3%81%84%E3%82%8B%E3%81%AE%E3%81%8B).
- Mozilla puts the problem in Bugzilla and the fix in the message ([how to submit a patch](https://source.firefox.dev/docs/contributing/how_to_submit_a_patch.html)); the kernel, Google and UK GDS want the problem in the message itself. The skill takes the middle: a one-line summary of the issue, then the link.

## The description must match the diff

- Authors "say they are doing one thing, while they are doing many more." Bacchelli and Bird, ICSE 2013, [Expectations, outcomes, and challenges of modern code review](https://web.eecs.umich.edu/~weimerw/2018-481/readings/codereview.pdf).
- In a study of agent-written PRs, descriptions inconsistent with the diff went with much lower acceptance and slower merges; phantom claims were the largest category, then understated scope, then placeholder text. Gong et al., MSR 2026, [arXiv 2601.04886](https://arxiv.org/html/2601.04886v2). Observational; it shows association, not cause.
- Some reviewers distrust descriptions and check against the code. Ram et al., FSE 2018, [What makes a code change easier to review](https://zenodo.org/records/1323659/files/preprint.pdf).
- One outcome per change. [Gerrit, crafting changes](https://gerrit-review.googlesource.com/Documentation/dev-crafting-changes.html); [Google, small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html); [PostgreSQL, submitting a patch](https://wiki.postgresql.org/wiki/Submitting_a_Patch).

## Verification

- Report what a reviewer can't see, not the suites CI runs. GitLab's [Default MR template](https://gitlab.com/gitlab-org/gitlab/-/raw/master/.gitlab/merge_request_templates/Default.md); [rustc-dev-guide, LLM guidance](https://rustc-dev-guide.rust-lang.org/llm-guidance/writing.html); [Chromium contributing](https://chromium.googlesource.com/chromium/src/+/HEAD/docs/contributing.md); [Phabricator test plans](https://secure.phabricator.com/book/phabricator/article/differential_test_plans/). **House rule:** local verify or smoke results count, because CI runs only when a PR leaves draft.
- Say what wasn't verified. Linux kernel, [AI coding assistants](https://docs.kernel.org/process/coding-assistants.html); [Classmethod (Japan)](https://dev.classmethod.jp/articles/reviewable-pr/); Apache Doris's ["Not examined" entry](https://raw.githubusercontent.com/apache/doris/master/.github/PULL_REQUEST_TEMPLATE.md).
- Evidence belongs to content: the kernel drops Tested-by and QEMU drops Reviewed-by after substantial change; Node.js requires fresh approval after new pushes. **House rule:** name the exact head commit; reviewers record the full SHA.

## Steering the reviewer

- The reviewer first decides whether the change should exist at all. [Google, navigating a CL](https://google.github.io/eng-practices/review/reviewer/navigate.html).
- Point at where the risk and judgment calls are, and which parts are mechanical. GitLab's [Reviewer Focused template](https://gitlab.com/gitlab-org/gitlab/-/raw/master/.gitlab/merge_request_templates/Reviewer%20Focused.md); Classmethod; [Kubernetes PR guide](https://raw.githubusercontent.com/kubernetes/community/master/contributors/guide/pull-requests.md) (say how generated changes were produced).
- Stating the kind of feedback wanted had the strongest association with merging in Pirouzkhah et al., MSR 2026, [arXiv 2602.14611](https://arxiv.org/html/2602.14611), though first responses were slower. Use it when the request isn't obvious, not routinely.
- Japanese templates add sections US ones rarely have: non-goals (やらないこと), what users can now do and can no longer do (できるようになること / できなくなること), where to focus review (特にレビューして欲しい箇所), and caveats such as deploy order (注意事項). [Zenn example](https://zenn.dev/keigo_hirohara/articles/c4edf416351aab); [Luup](https://zenn.dev/luup_developers/articles/server-watanabe-20231205).

## Risk, rollout and UI

- A revert plan someone without context can follow (Phabricator); upgrade and security impact flags ([OpenStack](https://docs.openstack.org/contributors/common/git.html)); breaking changes in user terms with a migration path ([Angular template](https://raw.githubusercontent.com/angular/angular/main/.github/PULL_REQUEST_TEMPLATE.md), Gitea, Home Assistant); raw SQL and query plans for database changes ([GitLab database review](https://gitlab.com/gitlab-org/gitlab/-/raw/master/doc/development/database_review.md)).
- Reviews broke down when reviewers didn't know whether a change was urgent. Sadowski et al., [Modern code review: a case study at Google](https://storage.googleapis.com/gweb-research2023-media/pubtools/4476.pdf).
- Before and after screenshots for UI changes (GitLab), light and dark mode (Django). Pair every image with text: images aren't translated ([Google, writing for a global audience](https://developers.google.com/style/translation)) and need alt text (GDS).

## Length, structure and language

- No universal length. Scale to the reviewer's unfamiliarity and the change's size and risk (Pirouzkhah et al.; Bacchelli and Bird). Overlong descriptions are a sign the PR does too much ([Shopify](https://shopify.engineering/on-the-importance-of-pull-request-discipline)); [Ghostty's AI policy](https://github.com/ghostty-org/ghostty/blob/main/AI_POLICY.md) calls verbose agent output noise.
- Content matters more than structure. Most template elements had negligible association with outcomes (Pirouzkhah et al.).
- Summary first, informative headings, about 20 words per sentence, one term per concept, no idioms. EU [How to write clearly](https://www.cef-see.org/mnt/webdata/static/fisr/2020_How%20to%20write%20clearly.pdf); Google's global-audience guide.
- **Skill choice:** a repository template is filled in, not pruned. Rails and Home Assistant let contributors delete inapplicable sections, and Findy prunes unused ones; here that is a template-maintenance change, not a per-PR edit.

## Keeping it true

- Describe the final state, not the history. LLVM: the title and description [describe the final changes](https://llvm.org/docs/GitHub.html); [Gitea CONTRIBUTING](https://github.com/go-gitea/gitea/blob/main/CONTRIBUTING.md): keep the summary current; Google: re-read before submitting.
- Keep round-to-round deltas out of permanent text: the kernel puts them below `---` ([submitting patches](https://docs.kernel.org/process/submitting-patches.html)), OpenStack forbids patch-set comments, CPython strips "adjust per review" from squash messages ([git boot camp](https://devguide.python.org/getting-started/git-boot-camp/)). Generate the delta with [git range-diff](https://git-scm.com/docs/git-range-diff).
- Where the body lands varies: Rust and LLVM put it in the commit; GitHub's default squash ([docs](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/configuring-commit-squashing-for-pull-requests)) and GitLab's ([commit templates](https://docs.gitlab.com/user/project/merge_requests/commit_templates/)) don't. On 2026-12-10 both claude-improvements and the anytype-heart fork used `COMMIT_MESSAGES`.
- Stacks: each PR's description stands alone ([Graphite](https://graphite.com/docs/best-practices-for-reviewing-stacks)).

## Issue links

- Go uses "Fixes" only for complete fixes and "For #N" or "Updates #N" otherwise; OpenStack grades Closes-Bug, Partial-Bug and Related-Bug; Rust writes "Fixes (after beta backport)" to avoid early closing. **House rule:** never a closing keyword, even for a complete fix. `Refs #n` or `Part of #n` with one line on the contribution; an independent evaluator closes the issue (`~/.agents/guides/issue-completion.md`).
- @-mentions in text that becomes a commit re-notify on every cherry-pick (LLVM, Kubernetes).

## AI-written descriptions

- Typical failures: phantom changes, understated scope, overstated verification, restating the diff, verbosity, placeholders and fabricated details (Gong et al.; Ghostty; [curl on AI slop](https://daniel.haxx.se/blog/2025/07/14/death-by-a-thousand-slops/)). Developers editing Copilot drafts mostly deleted walkthrough bullets and added intent, links and testing (Xiao et al., [arXiv 2402.08967](https://arxiv.org/html/2402.08967v1)).
- Some projects ban AI-written descriptions: [LLVM](https://llvm.org/docs/AIToolPolicy.html), rustc, [Forgejo](https://codeberg.org/forgejo/governance/raw/branch/main/AIAgreement.md), [QEMU](https://www.qemu.org/docs/master/devel/llm-usage.html). Others require disclosure in their own format: kernel `Assisted-by:`, [ASF](https://www.apache.org/legal/generative-tooling.html) `Generated-by:`, QEMU `AI-used-for:`. rustc lists the 🤖 Claude Code line as a poor disclosure. **House rule:** the 🤖 line is required, except on PRs handled with the `upstream-pr` skill (third-party projects, and some PRs to Daniel's own public repos), which follow the upstream's policy.

## Gaps

No primary PR-description guidance turned up from Cybozu, Mercari, LY, Spotify, Booking.com, SAP, or Indian and Brazilian organizations. Japanese coverage comes from individual and smaller-company engineering blogs, and Chinese-origin coverage from Apache Doris, DolphinScheduler and TiDB templates.
