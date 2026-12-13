## GitHub identity in cloud sessions

Which account a GitHub write goes out as depends on who owns the repository.
Writes are pull requests, comments, reviews, review replies, resolved threads
and review requests.

**Daniel's repositories** (owned by `DanielGarcia-Carrillo`, his forks
included): every write goes out as `dgc-agent[bot]`, never as Daniel. The
cloud proxy sends any plain `gh` or `gh api` call as Daniel, so make those
writes with the relay:

```sh
agent-github-relay OWNER/REPO METHOD PATH [BODY_FILE|-]
```

`PATH` is a REST path under `repos/OWNER/REPO/`, or `graphql`. Reading with
plain `gh api` is fine, and pushes keep the session's own Git credentials.
See `actions/agent-github/README.md` in claude-improvements.

In those repositories, never make a write as Daniel instead, whatever the
reason. If the relay can't run because the repository has no
`.github/workflows/agent-github.yml` on its default branch or no
`DGC_AGENT_PRIVATE_KEY` secret, leave the write as a to-do: tell Daniel once
that the repository still needs the workflow (copy
`actions/agent-github/caller.yml`, pinned to a claude-improvements `main`
commit) and the secret, and give him what you would have posted. If the relay
fails for any other reason, report the error the same way.

**Every other repository** (such as the upstream projects his forks come
from): writes go out as Daniel, with plain `gh` or `gh api`. Don't use the
relay there; it refuses repositories he doesn't own. The rules for when to
write still apply: an upstream pull request or comment waits for his go.

In a public repository the relay's run log is public, request and response
included, so send only what is meant to be published there.
