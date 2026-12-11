# Triaging tracked issues

Every tracked issue carries three things from the moment it is filed: a type, a priority and an organizing element that says what the work is for. An agent that files an issue sets all three itself. An issue without them is untriaged and stays visibly so until someone fills them in.

## Where work is tracked

- **Private repositories:** Linear, in the project for that repository. Ideas that belong to no repository yet go in the team's ideas project.
- **Public repositories:** that repository's GitHub issues, never Linear (see the shared issue-completion guide).
- **Forks of other people's projects:** the upstream's own process. Nothing here applies to them.

The two systems never refer to each other in public. A public issue, PR, label, milestone or comment names no Linear key, Linear project, Linear URL or private repository. A combined view of both stays private (the triage audit and the pr-queue dashboard). A Linear issue may link to a public GitHub issue, since Linear is private.

## Type

Every issue has exactly one type.

| Type | Use it for |
|---|---|
| Bug | Something that worked, or was meant to work, does not. |
| Feature | New user-visible capability. |
| Improvement | A change to an existing capability: behavior, performance, UX, documentation. |
| Chore | CI, dependencies, toolchains, refactoring, repository upkeep. No user-visible change. |
| Exploration | A question to answer: a spike, research, a design comparison or an idea. Its outcome is a decision or new issues, not shipped code. |

## Priority

Priority says in which order to do the work. It is judged by type, because a High bug and a High feature are urgent for different reasons.

| | Bug | Feature | Improvement / Chore | Exploration |
|---|---|---|---|---|
| **Urgent** | Users are broken, data is lost or exposed, or `main` CI is red for everyone. | A hard date is imminent, such as a festival going live. | Blocks every merge or handoff. | Rare: urgent work is waiting on the answer right now. |
| **High** | Visible defect with no workaround, or a flaky gate that keeps burning CI minutes. | On the critical path of the active milestone. | Has a measured cost (CI minutes, agent time, review load), or blocks a High issue. | The active milestone is waiting on the decision. |
| **Medium** | Has a workaround, or is an edge case. | In the milestone, off its critical path. | A planned quality gate or cleanup. | Informs the next milestone. |
| **Low** | Cosmetic. | Nice to have; titles marked "(later)". | Opportunistic. | An idea with no deadline. |

"No priority" means untriaged. It is never a deliberate choice.

Rules that apply to every type:

- A sub-issue starts at its parent's priority and may be lower, not higher.
- A blocker is at least as high as the highest issue it blocks.
- Keep about three issues Urgent at a time. An issue still Urgent after a week is re-triaged: either it gets done now or it was never Urgent.
- When an agent sets a priority, it gives the reason in one line in the issue body or a comment, citing the row above.
- An agent never lowers a priority Daniel set. It may propose a change in a comment and leave the decision to him.

## Organizing element

The organizing element says what the work is for and roughly when. Priority orders work within it.

- **Linear:** a project, plus either a project milestone or a parent issue (an epic). Issues in the ideas project need only the project.
- **GitHub:** a milestone in the repository, or a parent issue (sub-issue). A repository with no milestones yet gets one before its first issue that needs it; prefer an outcome name ("Python template", "Docs refresh") to a date.

## Recording it

**Linear.** Set `priority` (1 Urgent, 2 High, 3 Medium, 4 Low), the `project`, and `projectMilestone` or `parentId` in the same call that creates the issue. Add exactly one label from the Type group. Where the team has Triage turned on with a required priority, an issue that lands in Triage cannot leave it without one.

**GitHub.** A repository with only GitHub's default labels has none of these yet, so create them before its first triaged issue, once, with `gh label create 'type: bug'` and so on for each type and priority label and `needs-triage`. Then apply one `type: …` label and one `priority: …` label (`priority: urgent`, `high`, `medium`, `low`), and set the milestone, in the same `gh issue create` call where possible. Issue forms require a type from whoever files the issue. Reporters do not choose the priority: an issue filed without one gets `needs-triage`, and whoever triages it adds the priority label and removes `needs-triage`. Treat GitHub's default `bug` and `enhancement` labels as `type: bug` and `type: feature` until the issue is relabeled.

## Ownership

Set the priority and milestone of issues you file in your own track. On someone else's track (for example a track another agent owns), file with your best judgment and flag the choice to that track's owner; to change an existing issue there, propose the change to the owner instead of making it. A product-direction call (what a milestone contains, which milestone comes next) is Daniel's or the project PM's, not the filing agent's.

## Keeping it complete

A weekly audit lists, per repository and project, the issues missing a type, a priority or an organizing element, and the Urgent issues older than a week. Fix your own track's gaps; report the rest to Daniel with a proposed value and a confidence for each. Started issues without a priority come first, because their order is already being decided implicitly.
