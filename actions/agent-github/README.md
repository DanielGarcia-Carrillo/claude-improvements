# agent-github

Lets a session that can't hold the dgc-agent app's token, such as a Claude
Code cloud session, open pull requests, comment and review as
`dgc-agent[bot]`. A cloud session's network proxy replaces any GitHub token
with the owner's own, so the call has to run on GitHub instead.

```mermaid
sequenceDiagram
  participant S as Cloud session
  participant W as agent-github workflow
  participant G as GitHub API
  S->>W: relay: workflow_dispatch (as the owner)
  W->>W: mint a dgc-agent token for this repository
  W->>G: the call (as dgc-agent[bot])
  W-->>S: response as a job annotation
```

## Setting up a repository

1. Add the app's private key (the whole `.pem` file) as the repository secret
   `DGC_AGENT_PRIVATE_KEY`, under Settings > Secrets and variables > Actions.
2. Copy [`caller.yml`](caller.yml) to `.github/workflows/agent-github.yml`, with
   `PIN` replaced by a commit on this repository's `main`, and merge it: GitHub
   only dispatches workflows on the default branch.
3. Make sure the dgc-agent app is installed on the repository.

## Calling it

```sh
tools/agent-github/relay OWNER/REPO POST repos/OWNER/REPO/pulls - <<'JSON'
{"title": "…", "head": "my-branch", "base": "main", "body": "…", "draft": true}
JSON
```

`relay` prints the response JSON, or its `id`, `number`, `html_url` and a few
other fields when it is long. It exits 1 with GitHub's message when the call
fails. Each call takes about 15 to 30 seconds, mostly the runner starting.

## Limits

- Only dispatches by `DanielGarcia-Carrillo` run; the token covers only the
  calling repository, and a REST path must name it. `graphql` is allowed for
  what REST can't do, such as resolving review threads.
- Inputs and the response appear in the run's log, visible to anyone who can
  read the repository. Use it only in private repositories, or for content
  that is public anyway.
- Pushing stays with the session's own Git credentials. The pull request,
  comments and reviews are the bot's; the commits keep their author.
