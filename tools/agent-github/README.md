# Agent GitHub identity

These scripts make `gh` and `git` act as the `dgc-agent` GitHub App inside an
agent session, so pull requests, reviews and comments show up as
`dgc-agent[bot]` instead of the owner.

| Script | What it does |
|---|---|
| `gh-app-token` | Signs a JWT with the app's private key and prints an installation token, cached until 10 minutes before it expires. |
| `gh` | Runs the real `gh` with that token when `AGENT_GITHUB_APP` is set, and plain `gh` otherwise. |
| `git-credential-agent` | A Git credential helper that answers for `github.com` with that token. |
| `relay` | Makes one call as the bot through the repository's agent-github workflow, for sessions that can't hold the token. |

## Installing on a machine

1. Put the app's private key at `~/.config/agent-github/dgc-agent.pem` (mode
   600), or point `AGENT_GITHUB_KEY` at it. Never commit it.
2. Link the scripts into `~/.local/bin`, ahead of the real `gh` on `PATH`:

   ```sh
   for f in gh gh-app-token git-credential-agent; do
     ln -sfn "$PWD/tools/agent-github/$f" "$HOME/.local/bin/$f"
   done
   ```

3. Set `AGENT_GITHUB_APP=dgc-agent` in the agent's settings (`env` in Claude
   Code's `settings.json`, and the same in Codex), and add the credential
   helper for agent pushes:
   `git config --global credential.https://github.com.helper "$HOME/.local/bin/git-credential-agent"`.

They need `bash`, `curl`, `jq` and `openssl`, and run on macOS and Linux.

## Claude Code cloud sessions

A cloud session's network proxy authenticates GitHub requests with the
owner's connected GitHub account and replaces any token a command sends, so
these scripts can't make a cloud session act as the bot. A cloud session uses
`relay` instead, which dispatches the repository's
[agent-github workflow](../../actions/agent-github/README.md) so the call runs
on GitHub as the bot. It gets the guides and skills from
[`tools/cloud-setup.sh`](../cloud-setup.sh).
