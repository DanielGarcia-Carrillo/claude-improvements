# Visual regression (exploration)

Status: **AVRT hosted reports are the default for private projects**
(Daniel, 2026-12-14). Every visual test in a new private project runs
through [AVRT](https://github.com/DanielGarcia-Carrillo/visual-regression-testing)
and publishes a hosted report; set it up from AVRT's `actions/README.md`,
"Optional protected R2 report pages". festival-scheduler and AVRT's own
viewer capture use it. The rest of this page predates AVRT's release and
still applies to public projects, which have no private reports bucket.
Checked on 2026-10-20.

## The plan

AVRT, the in-house visual regression tool built for agent workflows, is
released and is the pixel-diff check for private projects: deterministic
comparisons, `main` commits as baselines, a hosted per-PR report. Public
projects keep the built-in screenshot assertions below until AVRT can
publish their reports somewhere other than the private reports bucket.
Whatever does the diffing, a PR that changes the UI shows representative
screenshots in its description. Agents keep attaching them unless AVRT's PR
summary includes them.

## Public projects, until then

- **PR screenshots** (already in the web template): `pnpm screenshots`
  captures every story and screen, and the agent puts the ones that show its
  change, before and after, in the PR description. It shows changes; it
  doesn't fail the build, and it catches only what the agent thinks to look
  at.
- **Playwright `toHaveScreenshot`** for whole screens, and **Vitest
  `toMatchScreenshot`** for stories in browser mode.
- Generate and update baselines only in one pinned environment (CI, or the
  Playwright Docker image for its version). Fonts and anti-aliasing differ
  across machines, so a baseline from a laptop fails in CI.
- Mask anything that changes on its own (dates, live data) and keep reduced
  motion on, as the template's Playwright config does.
- Prefer aria snapshots (`toMatchAriaSnapshot`) for structure: they catch
  structure and content regressions without pixel noise, but not layout or
  styling.

## Hosted alternatives

| Service | Fit | Note |
|---|---|---|
| Chromatic | Storybook-first, review UI | Paid beyond its free snapshots; the Playwright integration reached 1.0 in 2026-09 |
| Argos | Playwright, Storybook and Vitest integrations | Separate allowance from Chromatic; a review UI for Vitest's screenshots |
| Lost Pixel | — | Archived 2026-04; don't adopt |

## Revisit when

AVRT can publish a public project's reports (a public or per-project
reports store); then make it the pixel-diff check there too, in place of
any screenshot assertions. Keep attaching PR screenshots unless AVRT's PR
summary shows them itself.
