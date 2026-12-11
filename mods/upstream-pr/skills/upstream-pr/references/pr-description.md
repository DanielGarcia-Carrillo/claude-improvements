# Writing the pull request description

The reader is a maintainer who has never seen this work, owes the
contributor nothing and has many pull requests to get through. The
description should let them decide quickly whether the problem is real and
whether the change is the right size for it.

The upstream's template sets the sections. Put the content below into the
sections it gives; use the order here only where the template leaves room,
or when there is none.

## What goes in, in this order

**1. The problem.** Start with what is wrong or missing, from the point of
view of someone using the project:

- the impact: who hits it, and what happens to them;
- how to reproduce it, in the fewest steps that work, with versions when
  they matter;
- what was expected, and what happens instead;
- the upstream issues that report it. Search before writing; link each one.
  Use a closing keyword (`Fixes #12`) only when this pull request fully
  resolves the issue and targets the default branch. Otherwise `Refs #12`.
  In own-repo mode, always `Refs #12` or `Part of #12`: the user's own
  rules keep closing keywords out.

**2. The changes.** At a high level: what is changed, added or removed, and
for each change, what it solves. A reviewer should be able to match each
part of the diff to a reason.

- Say which commits are refactoring and which change behavior.
- When the architecture changes (a new component, a different flow of
  control or data, a changed protocol), add a mermaid diagram that shows
  it: a sequence diagram for interactions over time, a flowchart for
  decisions or data flow. Show before and after when the difference is the
  point. No diagram for a change a sentence explains.
- Mention an alternative only when a reviewer would likely ask why it
  wasn't taken.

**3. Risks.** Only what a reviewer needs to weigh: a behavior that changes
for existing users, a migration, a performance cost. Critical and high
risks are fixed before the description is written, so they don't appear
here as open questions. Leave out scenarios that are unlikely in real use.

**4. Testing.** The extent of local verification, taken from the
verification record and from nothing else:

- what was run locally and passed, named the way the project names it;
- what was checked by hand, as written steps a reviewer can follow, with
  the before and after captures;
- the platforms, versions or configurations that covered;
- what was **not** verified locally, and why, so the reviewer knows what
  rests on CI or on their own check.

"Tested locally" with no scope is not a statement of verification. A claim
the record doesn't back doesn't go in.

Manual steps are written for someone who knows the project. Give the steps
particular to this change; skip the ones every contributor knows, such as
how to build or sign in.

**5. Whatever else the template asks for.** Release notes, checklists,
disclosure fields. Answer each one; leave none blank or deleted.

## What stays out

- **Any "created by", "generated with" or agent signature line.** If the
  upstream requires AI disclosure, give it in the form they ask for, in
  the place they ask for it.
- **Anything that identifies a person or a private system:** tokens, email
  addresses, phone or account numbers, real names other than public
  handles, home-directory paths, internal hostnames, agent session ids or
  links. This covers the text, the captures, logs pasted as evidence and
  the diagrams.
- **Process that means nothing to a third party:** how the work was
  reviewed before it got here, a rebase onto changes that aren't upstream,
  plans for later features, internal tracker keys, private project or tool
  names.
- **Documentation of each function added.** The diff shows them. Describe
  the change, not its parts.
- **A retelling of the diff**, file by file or commit by commit.
- **Padding:** restating the title, thanking the reader, summaries of the
  summary, a list of everything that was considered.
- **Claims that weren't checked.** If it wasn't built, run or reproduced,
  say that instead.

## Length and voice

Short enough to read in a couple of minutes; a small fix may need ten
lines. Plain sentences in the user's voice, first person where natural.
Look at the upstream's recently merged pull requests and match their
length and register. Follow the project's title format; it is often the
commit subject.

## A skeleton, for when the upstream has no template

````markdown
## Problem

Saving a profile with an empty display name returns a 500 and loses the
other edits on the form. Reported in #412.

To reproduce:
1. Open Settings → Profile.
2. Clear "Display name" and change any other field.
3. Save.

Expected: a validation message, other edits kept. Actual: a 500 page.

## Changes

- Validate the display name in the form handler, so an empty value is
  rejected before the write that used to fail on the NOT NULL column.
- Keep submitted values when validation fails, which the handler dropped.

The first commit moves the handler's parsing into a function with no
change in behavior; the second makes the fix.

## Testing

- `make test` and `make lint` pass locally on Linux (Python 3.13).
- Added a test that fails without the fix.
- By hand in Firefox: the steps above now show the message and keep the
  other fields. Before and after:

  | Before | After |
  |---|---|
  | ![500 page](…) | ![validation message](…) |

- Not verified: the MySQL backend, which I can't run locally; CI covers it.

Fixes #412
````

## What changes for the draft on the fork

The fork draft carries the same description, so the user reviews what the
upstream will read. The differences:

- **No links to the upstream.** No `#12`, `owner/repo#12` or issue URLs, no
  closing keywords, no @-mentions: GitHub would post each as a notice on
  the upstream. Write `` `issue 12` `` in a code span, and swap in the real
  references when writing the upstream description.
- **A "Review notes" section at the end**, for the user only: the medium
  risks and your recommendation on each, open questions, what only they
  can do. It is removed before the upstream description is written. The
  fork is public, so the privacy rules above apply to it too.
